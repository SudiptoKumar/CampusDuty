import { requireUser } from "./_lib/auth.js";
import { buildBootstrap } from "./_lib/bootstrap.js";
import { missingDbEnv, readBootstrapData } from "./_lib/db.js";
import { accessDenied, dbFailure, guardRequest } from "./_lib/guard.js";
import { methodNotAllowed, notConfigured, send } from "./_lib/http.js";
import type { ApiRequest, ApiResponse } from "./_lib/http.js";

// GET /api/bootstrap - single post-sign-in call: user, profile,
// roles, permissions and access state. An authenticated role-less
// identity gets 200 with state="role_pending", role=null and all
// permissions false (no student fallback), so the client can show
// the pending screen instead of treating 403 as a generic error.
// Blocked/maintenance/dependency states stay honest 403/503.
async function inner(req: ApiRequest, res: ApiResponse): Promise<void> {
  if (req.method !== "GET") return methodNotAllowed(res, "GET");
  if (!guardRequest(req, res)) return;
  const auth = await requireUser(req);
  if (auth.ok === false) {
    if (auth.status === 503) return notConfigured(res, auth.missing ?? []);
    return send(res, 401, { error: "unauthorized" });
  }
  const result = await readBootstrapData(auth.user);
  if (!result) return notConfigured(res, missingDbEnv());
  if (result.ok === false) return accessDenied(res, result.decision);
  send(
    res,
    200,
    buildBootstrap({
      user: { id: auth.user.id, email: auth.user.email, name: auth.user.name },
      profile: result.profile,
      roles: result.roles,
    }) as unknown as Record<string, unknown>,
  );
}

export default async function handler(
  req: ApiRequest,
  res: ApiResponse,
): Promise<void> {
  try {
    await inner(req, res);
  } catch {
    dbFailure(res);
  }
}
