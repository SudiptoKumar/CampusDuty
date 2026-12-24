import { clientKey, send } from "./http.js";
import type { ApiRequest, ApiResponse } from "./http.js";
import { createHash } from "node:crypto";
import { rateLimit } from "./ratelimit.js";
import { bodyTooLarge, parseOrigin, sanitizedDbError } from "./security.js";

const MUTATING_METHODS = new Set(["POST", "PATCH", "PUT", "DELETE"]);
// Environments where a mutating request without an Origin header is
// tolerated (non-browser local tooling/tests). Deployed environments
// (preview/production) always require an exact Origin match.
const NO_ORIGIN_ENVS = new Set(["local", "development", "test"]);

/**
 * Mutation origin guard (CSRF defence in depth for the app API; the
 * Better Auth handler has its own equivalent). Rules:
 * - Safe methods always pass.
 * - When APP_ORIGIN is set, a mutating request must carry an Origin
 *   header exactly equal to that origin. A missing or different
 *   Origin is rejected, including in tests that set APP_ORIGIN.
 * - When APP_ORIGIN is unset, mutating requests pass only in
 *   local/development/test (or an unset APP_ENV, i.e. local tooling);
 *   preview/production without APP_ORIGIN fail closed.
 */
export function mutationOriginAllowed(
  req: ApiRequest,
  env: Record<string, string | undefined> = process.env,
): boolean {
  const method = (req.method ?? "GET").toUpperCase();
  if (!MUTATING_METHODS.has(method)) return true;
  const appOrigin = parseOrigin(env.APP_ORIGIN);
  if (env.APP_ORIGIN) {
    if (!appOrigin) return false; // misconfigured origin: fail closed
    const header = req.headers.origin ?? req.headers.Origin;
    const origin = parseOrigin(Array.isArray(header) ? header[0] : header);
    if (origin !== null && origin === appOrigin) return true;
    // Capacitor WebView origins are allowed only with a Bearer
    // token (never cookie-only), so CSRF surface does not widen.
    const auth = req.headers.authorization ?? req.headers.Authorization;
    const hasBearer = (Array.isArray(auth) ? auth[0] : auth)?.startsWith('Bearer ');
    const rawOrigin = Array.isArray(header) ? header[0] : header;
    return Boolean(hasBearer && (rawOrigin === 'https://localhost' || rawOrigin === 'capacitor://localhost'));
  }
  const appEnv = (env.APP_ENV ?? "").trim().toLowerCase();
  return appEnv === "" || NO_ORIGIN_ENVS.has(appEnv);
}

/**
 * Rate policy per bucket, not one 60/min IP bucket for everything:
 * normal navigation fires dozens of resource reads a minute and a
 * shared campus IP must not 429 Profile/Settings. Reads are
 * generous and keyed per signed-in user (hash of the bearer token,
 * never the token itself) falling back to IP; writes are tighter;
 * auth endpoints stay strictest and IP-keyed.
 */
export function rateLimitPolicy(req: ApiRequest): { key: string; limit: number } {
  const method = (req.method ?? "GET").toUpperCase();
  const path = (req.url ?? "").split("?")[0];
  const ip = clientKey(req);
  if (path.startsWith("/api/auth")) return { key: `auth:${ip}`, limit: 30 };
  const auth = req.headers.authorization ?? req.headers.Authorization;
  const token = Array.isArray(auth) ? auth[0] : auth;
  const who = token
    ? `u:${createHash("sha256").update(token).digest("hex").slice(0, 16)}`
    : `ip:${ip}`;
  if (!MUTATING_METHODS.has(method)) return { key: `read:${who}`, limit: 600 };
  return { key: `write:${who}`, limit: 180 };
}

// Returns false when the request was already answered (403/429/413).
export function guardRequest(
  req: ApiRequest,
  res: ApiResponse,
  env: Record<string, string | undefined> = process.env,
): boolean {
  if (!mutationOriginAllowed(req, env)) {
    send(res, 403, { error: "origin_not_allowed" });
    return false;
  }
  const policy = rateLimitPolicy(req);
  const rl = rateLimit(policy.key, policy.limit);
  if (!rl.allowed) {
    res.setHeader("Retry-After", String(rl.retryAfterSec));
    send(res, 429, { error: "rate_limited" });
    return false;
  }
  if (bodyTooLarge(req.body)) {
    send(res, 413, { error: "payload_too_large" });
    return false;
  }
  return true;
}
export function dbFailure(res: ApiResponse): void {
  send(res, 500, sanitizedDbError());
}
// Blocked (403) / maintenance or dependency-missing (503), honest state.
export function accessDenied(
  res: ApiResponse,
  decision: { status: number; error: string },
): void {
  send(res, decision.status, { error: decision.error });
}
