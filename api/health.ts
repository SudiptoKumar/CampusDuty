import { evaluateHealth } from "./_lib/health.js";
import { methodNotAllowed, send } from "./_lib/http.js";
import type { ApiRequest, ApiResponse } from "./_lib/http.js";

// Readiness, honest state only (Stage 1.9A-H): 200 only when the
// database, the selected auth mode's env (APP_ORIGIN must equal
// BETTER_AUTH_URL), the email transport config, and - when
// connection strings are present - the live auth/app tables and
// provisioning function are all in place. Reports missing NAMES
// only, never values.
export default async function handler(
  req: ApiRequest,
  res: ApiResponse,
): Promise<void> {
  if (req.method !== "GET") return methodNotAllowed(res, "GET");
  const report = await evaluateHealth(process.env);
  send(res, report.ready ? 200 : 503, {
    status: report.ready ? "ready" : "not_configured",
    configured: report.configured,
    missing: report.missing,
    env: process.env.APP_ENV ?? "unknown",
  });
}
