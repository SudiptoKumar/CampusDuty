// One function, two jobs (Vercel Hobby 12-function limit):
// action request/reset = legacy OTP flow,
// action send-verify/send-reset = premium branded auth email.
import { createPasswordOtpHandler } from "../_lib/password-otp-handler.js";
import { createAuthEmailHandler } from "../_lib/auth-email.js";
import { parseBody, type ApiRequest, type ApiResponse } from "../_lib/http.js";

const otpHandler = createPasswordOtpHandler();
const authEmailHandler = createAuthEmailHandler();

export default async function handler(
  req: ApiRequest,
  res: ApiResponse,
): Promise<void> {
  const body = parseBody(req);
  const action =
    body && typeof body === "object"
      ? (body as Record<string, unknown>).action
      : null;
  if (action === "send-verify" || action === "send-reset") {
    return authEmailHandler(req, res);
  }
  return otpHandler(req, res);
}
