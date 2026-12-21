// Firebase ID token verification without an admin secret: RS256
// signature checked against Google's public JWKS for securetoken,
// issuer/audience pinned to the Firebase project. The verified UID
// is then mapped to the existing Neon user UUID (migration 0008),
// linking by verified email so imported accounts keep their data.
import { createPublicKey, verify as cryptoVerify } from "node:crypto";
import { Pool } from "pg";

export interface FirebaseClaims {
  uid: string;
  email: string | null;
  emailVerified: boolean;
  name: string | null;
}

const JWKS_URL =
  "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";

interface Jwk {
  kid?: string;
  kty?: string;
  n?: string;
  e?: string;
}

let jwksCache: { keys: Jwk[]; expiresAt: number } | null = null;

export function firebaseProjectId(
  env: Record<string, string | undefined> = process.env,
): string | null {
  const id = (env.FIREBASE_PROJECT_ID ?? env.VITE_FIREBASE_PROJECT_ID)?.trim();
  return id ? id : null;
}

function base64UrlJson(part: string): Record<string, unknown> | null {
  try {
    return JSON.parse(Buffer.from(part, "base64url").toString("utf8")) as Record<
      string,
      unknown
    >;
  } catch {
    return null;
  }
}

/** Issuer of a JWT without verifying it (routing only, never trust). */
export function tokenIssuer(token: string): string | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const payload = base64UrlJson(parts[1]);
  return typeof payload?.iss === "string" ? payload.iss : null;
}

export function isFirebaseToken(
  token: string,
  env: Record<string, string | undefined> = process.env,
): boolean {
  const project = firebaseProjectId(env);
  return Boolean(
    project && tokenIssuer(token) === `https://securetoken.google.com/${project}`,
  );
}

async function fetchJwks(fetchImpl: typeof fetch): Promise<Jwk[]> {
  if (jwksCache && jwksCache.expiresAt > Date.now()) return jwksCache.keys;
  const response = await fetchImpl(JWKS_URL);
  if (!response.ok) throw new Error("jwks_unavailable");
  const data = (await response.json()) as { keys?: Jwk[] };
  const keys = Array.isArray(data.keys) ? data.keys : [];
  const maxAge = /max-age=(\d+)/.exec(response.headers.get("cache-control") ?? "");
  const ttlMs = maxAge ? Number(maxAge[1]) * 1000 : 60 * 60 * 1000;
  jwksCache = { keys, expiresAt: Date.now() + Math.min(ttlMs, 24 * 60 * 60 * 1000) };
  return keys;
}

export interface VerifyDeps {
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  nowSeconds?: number;
  /** Injectable JWKS for tests. */
  jwks?: Jwk[];
}

export async function verifyFirebaseIdToken(
  token: string,
  deps: VerifyDeps = {},
): Promise<FirebaseClaims | null> {
  const env = deps.env ?? process.env;
  const project = firebaseProjectId(env);
  if (!project) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const header = base64UrlJson(parts[0]);
  const payload = base64UrlJson(parts[1]);
  if (!header || !payload) return null;
  if (header.alg !== "RS256" || typeof header.kid !== "string") return null;
  if (payload.iss !== `https://securetoken.google.com/${project}`) return null;
  if (payload.aud !== project) return null;
  const now = deps.nowSeconds ?? Math.floor(Date.now() / 1000);
  const exp = Number(payload.exp);
  const iat = Number(payload.iat);
  if (!Number.isFinite(exp) || exp <= now) return null;
  if (!Number.isFinite(iat) || iat > now + 300) return null;
  const uid = typeof payload.sub === "string" ? payload.sub : "";
  if (!uid || uid.length > 128) return null;

  let keys: Jwk[];
  try {
    keys = deps.jwks ?? (await fetchJwks(deps.fetchImpl ?? fetch));
  } catch {
    return null;
  }
  const jwk = keys.find((key) => key.kid === header.kid && key.kty === "RSA");
  if (!jwk?.n || !jwk.e) return null;
  try {
    const key = createPublicKey({
      key: { kty: "RSA", n: jwk.n, e: jwk.e },
      format: "jwk",
    });
    const ok = cryptoVerify(
      "RSA-SHA256",
      Buffer.from(`${parts[0]}.${parts[1]}`),
      key,
      Buffer.from(parts[2], "base64url"),
    );
    if (!ok) return null;
  } catch {
    return null;
  }
  return {
    uid,
    email: typeof payload.email === "string" ? payload.email.toLowerCase() : null,
    emailVerified: payload.email_verified === true,
    name: typeof payload.name === "string" ? payload.name : null,
  };
}

export interface ResolvedIdentity {
  userId: string;
  /** True only when a brand new Neon profile was created. */
  created: boolean;
}

/**
 * Map a verified Firebase UID to the Neon user UUID via
 * cd_private.resolve_firebase_user (migration 0008). Returns null
 * when DATABASE_URL is absent; throws on DB errors so callers can
 * answer an honest 503 instead of signing anyone in wrongly.
 */
export async function resolveFirebaseUser(
  claims: FirebaseClaims,
  env: Record<string, string | undefined> = process.env,
): Promise<ResolvedIdentity | null> {
  const url = env.DATABASE_URL;
  if (!url) return null;
  const pool = new Pool({ connectionString: url, max: 1 });
  try {
    const result = await pool.query(
      `SELECT user_id, created FROM cd_private.resolve_firebase_user($1, $2, $3, $4)`,
      [claims.uid, claims.email, claims.name, claims.emailVerified],
    );
    const row = result.rows[0] as { user_id?: string; created?: boolean } | undefined;
    if (!row?.user_id) return null;
    return { userId: row.user_id, created: row.created === true };
  } finally {
    await pool.end().catch(() => undefined);
  }
}
