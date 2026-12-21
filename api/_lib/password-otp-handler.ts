import type { ApiRequest, ApiResponse } from "./http.js";
import { INVALID_JSON, methodNotAllowed, parseBody, send } from "./http.js";
import {
  passwordOtpDepsFromEnv,
  requestPasswordOtp,
  resetPasswordWithOtp,
} from "./password-otp.js";
import { bodyTooLarge, parseOrigin } from "./security.js";

export function createPasswordOtpHandler() {
  return async (req: ApiRequest, res: ApiResponse): Promise<void> => {
    if (req.method !== "POST") return methodNotAllowed(res, "POST");
    const origin = req.headers.origin;
    const appOrigin = parseOrigin(process.env.APP_ORIGIN);
    if (typeof origin === "string" && appOrigin && origin !== appOrigin) {
      return send(res, 403, { error: "origin_not_allowed" });
    }
    if (bodyTooLarge(req.body)) {
      return send(res, 413, { error: "payload_too_large" });
    }
    const body = parseBody(req);
    if (body === INVALID_JSON || !body || typeof body !== "object") {
      return send(res, 400, { error: "invalid_json" });
    }
    const input = body as Record<string, unknown>;
    const action = input.action;
    if (action !== "request" && action !== "reset") {
      return send(res, 400, { error: "invalid_action" });
    }
    const configured = passwordOtpDepsFromEnv();
    if (configured.ok === false) {
      return send(res, 503, {
        error: "email_not_configured",
        message: "Password recovery email is not configured yet.",
        missing: configured.missing,
      });
    }
    try {
      const result =
        action === "request"
          ? await requestPasswordOtp(configured.deps, { email: input.email })
          : await resetPasswordWithOtp(configured.deps, {
              email: input.email,
              code: input.code,
              newPassword: input.newPassword,
            });
      return send(res, result.status, result.body);
    } catch {
      return send(res, 500, {
        error: "internal_error",
        message: "Something went wrong. Please try again.",
      });
    }
  };
}
