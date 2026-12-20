// Access decision, pure and unit-tested (Stage 1.2 G06).
// Blocked enforcement must never fail open: when the dependency tables
// (user_blocks / system_settings) are missing or unreadable, the API
// answers an honest 503 instead of allowing the request.
export interface AccessFacts {
  profileBlocked: boolean;
  activeBlock: boolean;
  maintenanceMode: boolean;
}

export type AccessDecision =
  | { ok: true }
  | { ok: false; status: 403; error: "blocked" }
  | { ok: false; status: 403; error: "role_pending" }
  | { ok: false; status: 503; error: "maintenance" }
  | { ok: false; status: 503; error: "dependency_missing" };

export function decideAccess(facts: AccessFacts): AccessDecision {
  if (facts.profileBlocked || facts.activeBlock) {
    return { ok: false, status: 403, error: "blocked" };
  }
  if (facts.maintenanceMode) {
    return { ok: false, status: 503, error: "maintenance" };
  }
  return { ok: true };
}

// Postgres SQLSTATEs that mean a required dependency is not there yet:
// 42P01 undefined_table, 42703 undefined_column, 42883 undefined_function.
const DEPENDENCY_SQLSTATES = new Set(["42P01", "42703", "42883"]);

export function isDependencyMissing(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === "string" && DEPENDENCY_SQLSTATES.has(code);
}

export function dependencyMissingDecision(): Exclude<AccessDecision, { ok: true }> {
  return { ok: false, status: 503, error: "dependency_missing" };
}

/**
 * Stage 1.9 G16 default deny: an authenticated identity with no role
 * row gets no app access and no auto-assigned `student` role. A role
 * is granted only by an explicit owner/admin decision (audited in
 * admin_audit_logs), or to a proven new signup at provisioning.
 */
export function rolePendingDecision(): Exclude<AccessDecision, { ok: true }> {
  return { ok: false, status: 403, error: "role_pending" };
}

/** True for the provision_user role_pending exception (SQLSTATE 42501). */
export function isRolePendingError(error: unknown): boolean {
  // Walk the cause chain: Drizzle wraps driver errors.
  let current: unknown = error;
  for (let depth = 0; depth < 5 && current != null; depth++) {
    const e = current as { code?: unknown; message?: unknown; cause?: unknown };
    const message = typeof e.message === "string" ? e.message : "";
    if (message.includes("role_pending") && (e.code === "42501" || e.code === undefined)) {
      return true;
    }
    current = e.cause;
  }
  return false;
}

export interface ProvisioningFacts {
  hasProfile: boolean;
  roleCount: number;
  /** Proven new signup may receive the default student role. */
  origin: "new-signup" | "imported-or-unknown";
  /** Verified auth (email verified / verified session) is required. */
  verified: boolean;
}

export interface ProvisioningEligibility {
  eligible: boolean;
  /** Insert the default student role as part of provisioning. */
  grantDefaultStudent: boolean;
  reason: "existing_profile" | "has_role" | "new_signup" | "role_pending" | "unverified";
}

/**
 * Profile provisioning eligibility (Stage 1.9 G16). A profile-less
 * identity is provisioned only after verified auth AND eligibility:
 * it already holds a role, or it is a proven new signup (which then
 * receives `student`). An imported role-less identity is never
 * auto-granted a role and is not provisioned until the owner grants
 * one. An existing profile is returned as-is (access is still
 * role-gated separately in db.ts).
 */
export function provisioningEligibility(
  facts: ProvisioningFacts,
): ProvisioningEligibility {
  if (facts.hasProfile) {
    return { eligible: true, grantDefaultStudent: false, reason: "existing_profile" };
  }
  if (!facts.verified) {
    return { eligible: false, grantDefaultStudent: false, reason: "unverified" };
  }
  if (facts.roleCount > 0) {
    return { eligible: true, grantDefaultStudent: false, reason: "has_role" };
  }
  if (facts.origin === "new-signup") {
    return { eligible: true, grantDefaultStudent: true, reason: "new_signup" };
  }
  return { eligible: false, grantDefaultStudent: false, reason: "role_pending" };
}

// Idempotent provisioning (G06): insert-or-keep keyed by the Supabase
// Auth UUID. The first insert mints profiles.id once; every later call
// returns the same row, so UUIDs are preserved across retries and
// concurrent first requests. The executor is injected so the exact
// conflict behaviour is unit-tested without a live database; the real
// executor calls cd_private.provision_user (eligibility-gated, see
// provisioningEligibility) then SELECTs inside the identity
// transaction (see db.ts).
export interface ProvisionExecutor<Row> {
  insertIfAbsent(userId: string, name: string, email: string | null): Promise<void>;
  selectByUserId(userId: string): Promise<Row | null>;
}

export async function provisionProfile<Row>(
  executor: ProvisionExecutor<Row>,
  user: { id: string; email: string | null; name?: string },
): Promise<Row | null> {
  await executor.insertIfAbsent(user.id, user.name?.trim() || "Student", user.email);
  return executor.selectByUserId(user.id);
}

// Thrown inside the identity transaction when a rejection is discovered
// AFTER provisioning ran. Drizzle's Neon session rolls back on throw,
// so a rejected request can never commit an unintended profile row
// (Stage 1.3 gate condition). Caught outside the transaction in db.ts
// and converted back into the decision.
export class AccessAbort extends Error {
  readonly decision: Exclude<AccessDecision, { ok: true }>;
  constructor(decision: Exclude<AccessDecision, { ok: true }>) {
    super(`access rejected: ${decision.error}`);
    this.name = "AccessAbort";
    this.decision = decision;
  }
}

// Gate ordering (Stage 1.3): external block/maintenance facts are read
// BEFORE provisioning, so blocked/maintenance requests never insert a
// profile at all. Profile-flag blocks are only visible after the row
// is read; those abort the transaction instead of returning normally
// (a normal return would COMMIT the provisioning insert).
export interface AccessGate<Row> {
  readExternalFacts(): Promise<{ activeBlock: boolean; maintenanceMode: boolean }>;
  provision(): Promise<Row | null>;
  profileBlocked(row: Row): boolean;
}

export async function runAccessGate<Row>(
  gate: AccessGate<Row>,
): Promise<{ ok: true; profile: Row } | { ok: false; decision: Exclude<AccessDecision, { ok: true }> }> {
  const external = await gate.readExternalFacts();
  const early = decideAccess({ profileBlocked: false, ...external });
  if (early.ok === false) return { ok: false, decision: early };
  const profile = await gate.provision();
  if (!profile) throw new AccessAbort(dependencyMissingDecision());
  if (gate.profileBlocked(profile)) {
    throw new AccessAbort({ ok: false, status: 403, error: "blocked" });
  }
  return { ok: true, profile };
}
