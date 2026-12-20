import { requireUser } from "../_lib/auth.js";
import { guardRequest } from "../_lib/guard.js";
import { methodNotAllowed, notConfigured, send } from "../_lib/http.js";
import type { ApiRequest, ApiResponse } from "../_lib/http.js";

export default async function handler(
  req: ApiRequest,
  res: ApiResponse,
): Promise<void> {
  if (req.method !== "GET") return methodNotAllowed(res, "GET");
  if (!guardRequest(req, res)) return;
  const auth = await requireUser(req);
  if (auth.ok === false) {
    if (auth.status === 503) return notConfigured(res, auth.missing ?? []);
    return send(res, 401, { error: "unauthorized" });
  }
  send(res, 200, { user: { id: auth.user.id, email: auth.user.email } });
}
