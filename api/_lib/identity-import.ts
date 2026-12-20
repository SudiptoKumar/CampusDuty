// UUID-preserving identity import plan (Stage 1.8, G16 Stage 1.9).
//
// Source shape is the recovered Supabase structure (counts only in
// docs/evidence/stage-1-9-g16-auth.md): 21 auth users, 19 profiles,
// 2 profile-less users, 20 role rows held by only 15 distinct users
// (4 multi-role accounts), so 6 users are role-less - not 1 as the
// Stage 1.6 row-count arithmetic assumed. Both profile-less users
// are also role-less. Every password is a bcrypt hash.
// This module is pure planning + an executor interface: it never reads
// a dump and never touches a database by itself. The real import runs
// later, explicitly authorized, feeding rows through planIdentityImport
// and a PgIdentityImportExecutor; tests use fictional fixtures only.
//
// Mapping (per recovery doc):
// - auth.users -> Better Auth user, SAME UUID, email normalized,
//   emailVerified preserved, created/updated preserved.
// - encrypted_password -> credential account (providerId "credential",
//   accountId = user UUID), bcrypt hash kept verbatim as legacy marker.
// - Sessions/refresh/one-time tokens are NOT migrated.
// - DEFAULT DENY (G16): this import NEVER assigns a role and NEVER
//   creates a profile. Role-less imported identities are listed in
//   pendingRoleDecision; app access stays denied (role_pending)
//   until an explicit owner/admin role grant, audited in
//   admin_audit_logs. No auto-student at import, provisioning, or
//   first login for imported accounts.
// - A profile-less identity is listed in needsProvisioning ONLY when
//   already eligible: email verified AND holding at least one role.
//   Otherwise it waits in pendingRoleDecision / pendingVerification
//   and is provisioned only after verified auth + eligibility.
import { randomUUID } from "node:crypto";
import { isLegacyBcryptHash } from "./passwords.js";

export interface LegacyAuthUser {
  id: string;
  email: string;
  emailVerified: boolean;
  name?: string | null;
  image?: string | null;
  /** Supabase encrypted_password; expected bcrypt for every account. */
  passwordHash: string;
  createdAt: Date;
  updatedAt: Date;
  /** Existing profile row id, or null/absent for profile-less users. */
  profileId?: string | null;
  roles?: string[];
}

export interface BetterAuthUserRow {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  image: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface BetterAuthAccountRow {
  id: string;
  accountId: string;
  providerId: "credential";
  userId: string;
  password: string;
  createdAt: Date;
  updatedAt: Date;
}

export const KNOWN_ROLES = ["student", "cr", "admin", "super_admin"] as const;
export type KnownRole = (typeof KNOWN_ROLES)[number];
const ELEVATED: ReadonlySet<string> = new Set(["cr", "admin", "super_admin"]);
const ADMINISH: ReadonlySet<string> = new Set(["admin", "super_admin"]);

export interface IdentityImportPlan {
  users: BetterAuthUserRow[];
  accounts: BetterAuthAccountRow[];
  /**
   * Profile-less AND eligible (verified + holds a role): provision
   * the profile after verified auth. Never role-less identities.
   */
  needsProvisioning: string[];
  /**
   * Role-less imported identities (default deny): no profile
   * provisioning, no app access, no auto-student until an explicit
   * owner/admin role grant recorded in admin_audit_logs.
   */
  pendingRoleDecision: string[];
  /** Profile-less identities whose email is not verified yet. */
  pendingVerification: string[];
  counts: {
    users: number;
    profiles: number;
    profileLess: number;
    credentialAccounts: number;
    roleRows: number;
    distinctRoleHolders: number;
    usersWithoutRole: number;
    multipleRoleAccounts: number;
    elevatedDistinct: number;
    adminSuperDistinct: number;
    profileLessRoleLess: number;
    profileLessOnly: number;
    roleLessOnly: number;
    completeProfileAndRole: number;
    needsProvisioning: number;
    pendingRoleDecision: number;
  };
  errors: string[];
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/**
 * Build the import plan. Invalid rows are collected in `errors` and
 * excluded from users/accounts - never silently merged or dropped:
 * the caller must see zero errors before applying a real import.
 */
export function planIdentityImport(
  legacy: LegacyAuthUser[],
  idFactory: () => string = randomUUID,
): IdentityImportPlan {
  const users: BetterAuthUserRow[] = [];
  const accounts: BetterAuthAccountRow[] = [];
  const needsProvisioning: string[] = [];
  const pendingRoleDecision: string[] = [];
  const pendingVerification: string[] = [];
  const errors: string[] = [];
  const seenIds = new Set<string>();
  const seenEmails = new Set<string>();
  let profiles = 0;
  let profileLess = 0;
  let roleRows = 0;
  let distinctRoleHolders = 0;
  let usersWithoutRole = 0;
  let multipleRoleAccounts = 0;
  let elevatedDistinct = 0;
  let adminSuperDistinct = 0;
  let profileLessRoleLess = 0;
  let profileLessOnly = 0;
  let roleLessOnly = 0;
  let completeProfileAndRole = 0;

  for (const row of legacy) {
    const email = normalizeEmail(row.email ?? "");
    if (!UUID_RE.test(row.id)) {
      errors.push(`user ${row.id}: id is not a UUID`);
      continue;
    }
    if (seenIds.has(row.id)) {
      errors.push(`user ${row.id}: duplicate id`);
      continue;
    }
    if (!email.includes("@")) {
      errors.push(`user ${row.id}: missing/invalid email`);
      continue;
    }
    if (seenEmails.has(email)) {
      errors.push(`user ${row.id}: duplicate normalized email`);
      continue;
    }
    if (!isLegacyBcryptHash(row.passwordHash ?? "")) {
      errors.push(`user ${row.id}: password hash is not legacy bcrypt`);
      continue;
    }
    const roles = [...new Set(row.roles ?? [])];
    const unknownRole = roles.find(
      (r) => !(KNOWN_ROLES as readonly string[]).includes(r),
    );
    if (unknownRole) {
      errors.push(`user ${row.id}: unknown role ${unknownRole}`);
      continue;
    }
    if ((row.roles ?? []).length !== roles.length) {
      errors.push(`user ${row.id}: duplicate role rows`);
      continue;
    }
    seenIds.add(row.id);
    seenEmails.add(email);
    users.push({
      id: row.id,
      name: row.name?.trim() || "Student",
      email,
      emailVerified: row.emailVerified,
      image: row.image ?? null,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    });
    accounts.push({
      id: idFactory(),
      accountId: row.id,
      providerId: "credential",
      userId: row.id,
      password: row.passwordHash,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    });
    const hasProfile = Boolean(row.profileId);
    if (hasProfile) profiles += 1;
    else profileLess += 1;
    roleRows += roles.length;
    if (roles.length > 0) distinctRoleHolders += 1;
    else {
      usersWithoutRole += 1;
      pendingRoleDecision.push(row.id);
    }
    if (roles.length > 1) multipleRoleAccounts += 1;
    if (roles.some((r) => ELEVATED.has(r))) elevatedDistinct += 1;
    if (roles.some((r) => ADMINISH.has(r))) adminSuperDistinct += 1;
    if (!hasProfile && roles.length === 0) profileLessRoleLess += 1;
    else if (!hasProfile) profileLessOnly += 1;
    else if (roles.length === 0) roleLessOnly += 1;
    else completeProfileAndRole += 1;
    // Provisioning eligibility: verified auth + a held role. A
    // role-less profile-less identity stays pending the owner's
    // role decision; it is never auto-granted student here.
    if (!hasProfile) {
      if (!row.emailVerified) pendingVerification.push(row.id);
      else if (roles.length > 0) needsProvisioning.push(row.id);
    }
  }

  return {
    users,
    accounts,
    needsProvisioning,
    pendingRoleDecision,
    pendingVerification,
    counts: {
      users: users.length,
      profiles,
      profileLess,
      credentialAccounts: accounts.length,
      roleRows,
      distinctRoleHolders,
      usersWithoutRole,
      multipleRoleAccounts,
      elevatedDistinct,
      adminSuperDistinct,
      profileLessRoleLess,
      profileLessOnly,
      roleLessOnly,
      completeProfileAndRole,
      needsProvisioning: needsProvisioning.length,
      pendingRoleDecision: pendingRoleDecision.length,
    },
    errors,
  };
}

export interface IdentityImportExecutor {
  /** Insert-or-keep keyed by user UUID; true when a row was inserted. */
  insertUserIfAbsent(user: BetterAuthUserRow): Promise<boolean>;
  /** Insert-or-keep keyed by (providerId, accountId). */
  insertAccountIfAbsent(account: BetterAuthAccountRow): Promise<boolean>;
}

export interface IdentityImportResult {
  usersInserted: number;
  usersKept: number;
  accountsInserted: number;
  accountsKept: number;
  needsProvisioning: string[];
  /** Default-deny role-less identities awaiting an owner decision. */
  pendingRoleDecision: string[];
}

/** Idempotent apply: re-running the same plan inserts nothing twice. */
export async function applyIdentityImport(
  executor: IdentityImportExecutor,
  plan: IdentityImportPlan,
): Promise<IdentityImportResult> {
  if (plan.errors.length > 0) {
    throw new Error(
      `identity import plan has ${plan.errors.length} error(s); refusing to apply`,
    );
  }
  let usersInserted = 0;
  let accountsInserted = 0;
  for (const user of plan.users) {
    if (await executor.insertUserIfAbsent(user)) usersInserted += 1;
  }
  for (const account of plan.accounts) {
    if (await executor.insertAccountIfAbsent(account)) accountsInserted += 1;
  }
  return {
    usersInserted,
    usersKept: plan.users.length - usersInserted,
    accountsInserted,
    accountsKept: plan.accounts.length - accountsInserted,
    needsProvisioning: [...plan.needsProvisioning],
    pendingRoleDecision: [...plan.pendingRoleDecision],
  };
}

export interface ImportPool {
  query(
    text: string,
    params?: unknown[],
  ): Promise<{ rowCount: number | null }>;
}

/** Postgres executor against the auth schema (migration 0003). */
export class PgIdentityImportExecutor implements IdentityImportExecutor {
  constructor(private readonly pool: ImportPool) {}

  async insertUserIfAbsent(user: BetterAuthUserRow): Promise<boolean> {
    const result = await this.pool.query(
      `INSERT INTO auth."user"
         (id, name, email, email_verified, image, created_at, updated_at, origin)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'imported')
       ON CONFLICT (id) DO NOTHING`,
      [
        user.id,
        user.name,
        user.email,
        user.emailVerified,
        user.image,
        user.createdAt,
        user.updatedAt,
      ],
    );
    return (result.rowCount ?? 0) > 0;
  }

  async insertAccountIfAbsent(account: BetterAuthAccountRow): Promise<boolean> {
    const result = await this.pool.query(
      `INSERT INTO auth.account
         (id, account_id, provider_id, user_id, password, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (provider_id, account_id) DO NOTHING`,
      [
        account.id,
        account.accountId,
        account.providerId,
        account.userId,
        account.password,
        account.createdAt,
        account.updatedAt,
      ],
    );
    return (result.rowCount ?? 0) > 0;
  }
}

/**
 * Fictional fixture mirroring the G16 counts exactly: 21 users,
 * 19 with profiles, 2 profile-less (both role-less), 20 role rows
 * (student 14, cr 2, admin 2, super_admin 2) held by 15 distinct
 * users, 4 multi-role accounts (3 with exactly 2 roles, 1 with 3),
 * 6 role-less (4 with a profile), elevated distinct 4,
 * admin/super distinct 2. Role combinations are invented to match
 * those counts; no real account's combination is claimed.
 * Deterministic UUIDs/emails; caller supplies one synthetic bcrypt
 * hash reused for every row (structure test, not credential test).
 */
export function syntheticIdentityFixture(passwordHash: string): LegacyAuthUser[] {
  const rolesByUser: Record<number, string[]> = {
    12: ["student", "cr"],
    13: ["student", "cr"],
    14: ["student", "admin", "super_admin"],
    15: ["admin", "super_admin"],
  };
  const base = new Date("2026-01-01T00:00:00.000Z");
  return Array.from({ length: 21 }, (_, i) => {
    const n = i + 1;
    const suffix = String(n).padStart(12, "0");
    return {
      id: `00000000-0000-4000-8000-${suffix}`,
      email: `synthetic-user-${n}@example.test`,
      emailVerified: true,
      name: `Synthetic User ${n}`,
      passwordHash,
      createdAt: base,
      updatedAt: base,
      profileId:
        n <= 19 ? `10000000-0000-4000-8000-${suffix}` : null,
      roles: rolesByUser[n] ?? (n <= 11 ? ["student"] : []),
    };
  });
}
