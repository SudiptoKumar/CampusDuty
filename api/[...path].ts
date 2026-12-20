import { send } from "./_lib/http.js";
import type { ApiRequest, ApiResponse } from "./_lib/http.js";

// Unknown /api/* paths return JSON 404, never the SPA shell.
export default function handler(_req: ApiRequest, res: ApiResponse): void {
  send(res, 404, { error: "not_found" });
}
