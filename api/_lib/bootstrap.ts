// Bootstrap payload (Stage 1.9A-H): one GET returns everything the
// client needs after sign-in - user, profile, roles, permissions and
// the access state - instead of stitching session + profile calls.
//
// No student fallback, ever: an authenticated identity with no role
// row is state "role_pending" with role null and every permission
// false, until an owner/admin grants a role (G16). Only a proven new
// signup is provisioned profile+student (db.ts readBootstrapData).

export type BootstrapState = "ok" | "role_pending";

export interface BootstrapPermissions {
  student: boolean;
  cr: boolean;
  admin: boolean;
  superAdmin: boolean;
}

export interface BootstrapUser {
  id: string;
  email: string | null;
  name: string | null;
}

const ROLE_RANK: Record<string, number> = {
  student: 1,
  cr: 2,
  admin: 3,
  super_admin: 4,
};

/** Known roles only, highest first, de-duplicated. Unknown rows are dropped, never promoted. */
export function knownRoles(roles: readonly string[]): string[] {
  return [...new Set(roles.filter((role) => role in ROLE_RANK))].sort(
    (a, b) => ROLE_RANK[b] - ROLE_RANK[a],
  );
}

/** Hierarchy permissions: a higher role includes the lower ones. No role = all false. */
export function permissionsForRoles(
  roles: readonly string[],
): BootstrapPermissions {
  const rank = Math.max(0, ...knownRoles(roles).map((role) => ROLE_RANK[role]));
  return {
    student: rank >= ROLE_RANK.student,
    cr: rank >= ROLE_RANK.cr,
    admin: rank >= ROLE_RANK.admin,
    superAdmin: rank >= ROLE_RANK.super_admin,
  };
}

export function buildBootstrap<Profile>(input: {
  user: BootstrapUser;
  profile: Profile | null;
  roles: readonly string[];
}): {
  state: BootstrapState;
  user: BootstrapUser;
  profile: Profile | null;
  roles: string[];
  role: string | null;
  permissions: BootstrapPermissions;
} {
  const roles = knownRoles(input.roles);
  return {
    state: roles.length > 0 ? "ok" : "role_pending",
    user: input.user,
    profile: input.profile,
    roles,
    role: roles[0] ?? null,
    permissions: permissionsForRoles(roles),
  };
}
