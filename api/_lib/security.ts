// Pure security helpers, unit-tested without a live database.
export const MAX_BODY_BYTES = 524_288; // avatar data URL + notes
export function bodyTooLarge(body: unknown): boolean {
  if (body == null) return false;
  const s = typeof body === "string" ? body : JSON.stringify(body);
  return new TextEncoder().encode(s).length > MAX_BODY_BYTES;
}
export function isBlockedProfile(p: { is_shadow_banned?: boolean; is_soft_deleted?: boolean } | null): boolean {
  return Boolean(p && (p.is_shadow_banned || p.is_soft_deleted));
}
export type Role = "student" | "cr" | "admin" | "super_admin";
export function hasRole(roles: string[], required: Role): boolean {
  const rank: Record<string, number> = { student: 0, cr: 1, admin: 2, super_admin: 3 };
  return roles.some((r) => (rank[r] ?? -1) >= rank[required]);
}
export function ownsRelation(ownerId: string | null | undefined, userId: string): boolean {
  return ownerId != null && ownerId === userId;
}
const SECRET_RE = /(postgres(?:ql)?:\/\/[^\s"']+|Bearer\s+[A-Za-z0-9._-]+|eyJ[A-Za-z0-9._-]{20,}|service_role[^\s"']*)/gi;
export function redactForLog(input: string): string {
  return input.replace(SECRET_RE, "[redacted]");
}
export function sanitizedDbError(): { error: string; message: string } {
  return { error: "internal_error", message: "Something went wrong. Please try again." };
}

/** Parse a value that must be a bare http(s) origin; null otherwise. */
export function parseOrigin(value: string | undefined | null): string | null {
  if (!value) return null;
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (url.pathname !== "/" && url.pathname !== "") return null;
    if (url.search || url.hash || url.username || url.password) return null;
    return url.origin;
  } catch {
    return null;
  }
}
