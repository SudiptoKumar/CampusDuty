import { clientKey, send } from "./http.js";
import type { ApiRequest, ApiResponse } from "./http.js";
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
    return origin !== null && origin === appOrigin;
  }
  const appEnv = (env.APP_ENV ?? "").trim().toLowerCase();
  return appEnv === "" || NO_ORIGIN_ENVS.has(appEnv);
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
  const rl = rateLimit(clientKey(req));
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
