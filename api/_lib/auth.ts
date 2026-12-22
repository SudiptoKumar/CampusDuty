// Server-side session verification. Identity always comes from the
// verified session/token, never from a frontend-supplied user id.
//
// Stage 1.8/1.9: Better Auth cookie session is the primary path and
// the DEFAULT. The legacy Supabase JWT path is never a silent
// fallback: it runs only when explicitly selected for the migration
// window:
// - unset / AUTH_MODE=better-auth (or any unrecognized value)
//   -> cookie session only. A Bearer token alone is unauthorized.
// - AUTH_MODE=legacy       -> Supabase JWT only (rollback state).
// - AUTH_MODE=dual         -> cookie session first, then legacy JWT
//   when a Bearer token is presented. AUTH_LEGACY_JWT_ENABLED=false
//   disables the legacy leg in dual mode.
// Blocked/maintenance enforcement is not duplicated here: it runs in
// withUserDb (db.ts) for every API request and at session creation
// in better-auth.ts.
import { createClient } from "@supabase/supabase-js";
import { AuthNotConfiguredError, getCampusAuth } from "./better-auth.js";
import type { ApiRequest } from "./http.js";
import { validateClaims } from "./jwt.js";
import {
  firebaseProjectId,
  isFirebaseToken,
  resolveFirebaseUser,
  verifyFirebaseIdToken,
} from "./firebase-auth.js";
import type { FirebaseClaims, ResolvedIdentity } from "./firebase-auth.js";

export interface AuthedUser {
  id: string;
  email: string | null;
  name: string | null;
  /**
   * "new-signup" only when the verified auth row was created after
   * IDENTITY_IMPORT_CUTOVER_AT (see identityOrigin); every imported
   * or unproven identity is "imported-or-unknown" and must never be
   * auto-granted a role (Stage 1.9 G16, default deny).
   */
  origin: IdentityOrigin;
}

export type IdentityOrigin = "new-signup" | "imported-or-unknown";

/**
 * Distinguish a genuinely new signup from an imported identity.
 * Imported rows keep their pre-import created_at (preserved verbatim
 * by the identity import), so a verified auth row created strictly
 * after the import cutover instant cannot be an imported account.
 * The cutover env is set by the owner at import time; when it is
 * unset or unparsable, or created_at is missing/equal/earlier, the
 * identity is "imported-or-unknown" - fail closed, no auto-student.
 * created_at comes from the server-side session/user record only,
 * never from client input.
 */
export function identityOrigin(
  createdAt: Date | string | null | undefined,
  env: Record<string, string | undefined> = process.env,
  originField?: string | null,
): IdentityOrigin {
  // Server-side origin marker (auth.user.origin): 'new-signup' rows
  // are created only by the sign-up endpoint; identity-import writes
  // 'imported'. This is the primary distinction; the cutover instant
  // below remains a fallback for rows predating the marker.
  if (originField === "new-signup") return "new-signup";
  if (originField === "imported") return "imported-or-unknown";
  const cutoverRaw = env.IDENTITY_IMPORT_CUTOVER_AT?.trim();
  if (!cutoverRaw || !createdAt) return "imported-or-unknown";
  const cutover = Date.parse(cutoverRaw);
  const created =
    createdAt instanceof Date ? createdAt.getTime() : Date.parse(createdAt);
  if (!Number.isFinite(cutover) || !Number.isFinite(created)) {
    return "imported-or-unknown";
  }
  return created > cutover ? "new-signup" : "imported-or-unknown";
}

export type AuthResult =
  | { ok: true; user: AuthedUser }
  | { ok: false; status: 401 | 503; error: string; missing?: string[] };

export type AuthMode = "better-auth" | "legacy" | "dual" | "firebase";

export function authMode(
  env: Record<string, string | undefined> = process.env,
): AuthMode {
  const mode = env.AUTH_MODE?.trim().toLowerCase();
  if (mode === "legacy" || mode === "dual" || mode === "firebase") return mode;
  // Unset, "better-auth", or unrecognized: Better Auth only. Legacy
  // Supabase JWT requires an explicit AUTH_MODE=legacy|dual.
  return "better-auth";
}

export function legacyJwtEnabled(
  env: Record<string, string | undefined> = process.env,
): boolean {
  const mode = authMode(env);
  if (mode === "legacy") return true;
  if (mode === "better-auth") return false;
  return env.AUTH_LEGACY_JWT_ENABLED?.trim().toLowerCase() !== "false";
}

export function bearerToken(req: ApiRequest): string | null {
  const header = req.headers.authorization ?? req.headers.Authorization;
  const value = Array.isArray(header) ? header[0] : header;
  if (!value || !value.toLowerCase().startsWith("bearer ")) return null;
  const token = value.slice(7).trim();
  return token.length > 0 ? token : null;
}

export function cookieHeader(req: ApiRequest): string | null {
  const header = req.headers.cookie ?? req.headers.Cookie;
  const value = Array.isArray(header) ? header.join("; ") : header;
  return value && value.trim().length > 0 ? value : null;
}

/** True when the request carries a Better Auth session cookie. */
export function hasSessionCookie(req: ApiRequest): boolean {
  const cookie = cookieHeader(req);
  // Secure cookies get the __Secure- prefix from Better Auth.
  return Boolean(
    cookie && /(?:^|;\s*)(?:__Secure-)?campusduty\.session_token=/.test(cookie),
  );
}

export interface SessionUserLike {
  id: string;
  email?: string | null;
  name?: string | null;
  createdAt?: Date | string | null;
  origin?: string | null;
}

export type SessionGetter = (
  headers: Headers,
) => Promise<{ user: SessionUserLike } | null>;

export interface RequireUserDeps {
  env?: Record<string, string | undefined>;
  /** Injectable for tests; defaults to Better Auth getSession. */
  getSession?: SessionGetter;
  /** Injectable for tests; defaults to the Supabase JWT path. */
  legacy?: (req: ApiRequest) => Promise<AuthResult>;
  /** Injectable for tests; defaults to Firebase JWKS verification. */
  firebaseVerify?: (token: string) => Promise<FirebaseClaims | null>;
  /** Injectable for tests; defaults to Neon identity mapping. */
  firebaseResolve?: (
    claims: FirebaseClaims,
  ) => Promise<ResolvedIdentity | null>;
}

async function betterAuthSessionUser(
  req: ApiRequest,
  deps: RequireUserDeps,
): Promise<AuthResult | null> {
  const cookie = cookieHeader(req);
  if (!cookie) return null;
  const headers = new Headers({ cookie });
  try {
    const getSession: SessionGetter =
      deps.getSession ??
      (async (h) => getCampusAuth(deps.env).api.getSession({ headers: h }));
    const session = await getSession(headers);
    if (!session?.user?.id) return null;
    return {
      ok: true,
      user: {
        id: session.user.id,
        email: session.user.email ?? null,
        name: session.user.name ?? null,
        origin: identityOrigin(session.user.createdAt, deps.env ?? process.env, session.user.origin),
      },
    };
  } catch (error) {
    if (error instanceof AuthNotConfiguredError) {
      return {
        ok: false,
        status: 503,
        error: "not_configured",
        missing: error.missing,
      };
    }
    // Unverifiable cookie (expired/revoked/forged) is just
    // unauthenticated; a Bearer token may still authenticate in dual.
    return null;
  }
}

/**
 * Firebase Auth leg: Bearer ID token verified against Google JWKS,
 * then mapped to the Neon user UUID. Unverified email is refused
 * (verification mail is sent by Firebase). Better Auth cookie
 * sessions keep working as fallback during the switch.
 */
async function firebaseUser(
  req: ApiRequest,
  deps: RequireUserDeps,
): Promise<AuthResult | null> {
  const env = deps.env ?? process.env;
  if (!firebaseProjectId(env)) return null;
  const token = bearerToken(req);
  if (!token || !isFirebaseToken(token, env)) return null;
  const claims = deps.firebaseVerify
    ? await deps.firebaseVerify(token)
    : await verifyFirebaseIdToken(token, { env });
  if (!claims) return { ok: false, status: 401, error: "unauthorized" };
  if (!claims.emailVerified) {
    return { ok: false, status: 401, error: "email_not_verified" };
  }
  let resolved: ResolvedIdentity | null;
  try {
    resolved = deps.firebaseResolve
      ? await deps.firebaseResolve(claims)
      : await resolveFirebaseUser(claims, env);
  } catch (error) {
    const code = (error as { code?: unknown })?.code;
    console.error(
      "firebase resolve failed",
      typeof code === "string" && /^[A-Za-z0-9_]{1,16}$/.test(code) ? code : "unknown",
    );
    return {
      ok: false,
      status: 503,
      error: "not_configured",
      missing: ["db:cd_private.resolve_firebase_user"],
    };
  }
  if (!resolved) {
    return { ok: false, status: 503, error: "not_configured", missing: ["DATABASE_URL"] };
  }
  return {
    ok: true,
    user: {
      id: resolved.userId,
      email: claims.email,
      name: claims.name,
      origin: resolved.created ? "new-signup" : "imported-or-unknown",
    },
  };
}

export async function requireUser(
  req: ApiRequest,
  deps: RequireUserDeps = {},
): Promise<AuthResult> {
  const env = deps.env ?? process.env;
  const mode = authMode(env);

  if (mode !== "legacy") {
    const firebase = await firebaseUser(req, deps);
    if (firebase) return firebase;
    if (mode === "firebase") {
      return { ok: false, status: 401, error: "unauthorized" };
    }
    const session = await betterAuthSessionUser(req, deps);
    if (session) return session;
    if (mode === "better-auth") {
      return { ok: false, status: 401, error: "unauthorized" };
    }
  }

  if (!legacyJwtEnabled(env)) {
    return { ok: false, status: 401, error: "unauthorized" };
  }
  return deps.legacy ? deps.legacy(req) : requireLegacyUser(req, env);
}

/** Legacy Supabase JWT verification (migration window only, see header). */
export async function requireLegacyUser(
  req: ApiRequest,
  env: Record<string, string | undefined> = process.env,
): Promise<AuthResult> {
  const url = process.env.SUPABASE_URL;
  const anonKey =
    process.env.SUPABASE_PUBLISHABLE_KEY ?? process.env.SUPABASE_ANON_KEY;
  const missing = [
    ...(url ? [] : ["SUPABASE_URL"]),
    ...(anonKey ? [] : ["SUPABASE_PUBLISHABLE_KEY"]),
  ];
  if (missing.length > 0) {
    return { ok: false, status: 503, error: "not_configured", missing };
  }
  const token = bearerToken(req);
  if (!token) return { ok: false, status: 401, error: "unauthorized" };
  if (validateClaims(token, url as string).ok === false) {
    return { ok: false, status: 401, error: "unauthorized" };
  }

  const supabase = createClient(url as string, anonKey as string, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data.user) {
    return { ok: false, status: 401, error: "unauthorized" };
  }
  return {
    ok: true,
    user: {
      id: data.user.id,
      email: data.user.email ?? null,
      name: null,
      origin: identityOrigin(data.user.created_at, env),
    },
  };
}
