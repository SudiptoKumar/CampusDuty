// Premium Campus Duty auth email, sent by our own backend.
//
// Firebase blocks custom HTML templates and custom action URLs on
// this project (anti-spam, no custom domain), so we generate the
// verification / reset link through the Identity Toolkit REST API
// (sendOobCode with returnOobLink), rewrite its host to our own
// premium /auth/action page, and send branded HTML through Gmail
// SMTP (nodemailer). No firebase-admin runtime: its dependency
// chain pulls ESM-only jose and crashes the Vercel CJS function
// with ERR_REQUIRE_ESM. The service account JWT is signed with
// node:crypto and exchanged for a Google OAuth access token.
// When the SMTP or service account env is missing the endpoint
// answers 503 email_not_configured and the frontend falls back
// to Firebase's own mail, so auth email never breaks.
import { createSign } from "node:crypto";
import type { ApiRequest, ApiResponse } from "./http.js";
import { INVALID_JSON, methodNotAllowed, parseBody, send } from "./http.js";
import { bodyTooLarge, parseOrigin } from "./security.js";
import { verifyFirebaseIdToken } from "./firebase-auth.js";

export type AuthEmailKind = "verify" | "reset";

export interface AuthEmailConfig {
  smtpUser: string;
  smtpPassword: string;
  appOrigin: string;
  serviceAccount: { projectId: string; clientEmail: string; privateKey: string };
}

type Env = Record<string, string | undefined>;

export function authEmailConfig(
  env: Env = process.env,
): { ok: true; config: AuthEmailConfig } | { ok: false; missing: string[] } {
  const missing: string[] = [];
  const smtpUser = env.SMTP_USER?.trim();
  const smtpPassword = env.SMTP_APP_PASSWORD?.trim();
  if (!smtpUser) missing.push("SMTP_USER");
  if (!smtpPassword) missing.push("SMTP_APP_PASSWORD");

  let serviceAccount: AuthEmailConfig["serviceAccount"] | null = null;
  const rawJson = env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();
  if (rawJson) {
    try {
      const parsed = JSON.parse(rawJson) as Record<string, unknown>;
      const projectId = String(parsed.project_id ?? parsed.projectId ?? "");
      const clientEmail = String(parsed.client_email ?? parsed.clientEmail ?? "");
      const privateKey = String(parsed.private_key ?? parsed.privateKey ?? "");
      if (projectId && clientEmail && privateKey) {
        serviceAccount = { projectId, clientEmail, privateKey };
      }
    } catch {
      serviceAccount = null;
    }
    if (!serviceAccount) missing.push("FIREBASE_SERVICE_ACCOUNT_JSON");
  } else {
    const projectId = (env.FIREBASE_PROJECT_ID ?? env.VITE_FIREBASE_PROJECT_ID)?.trim();
    const clientEmail = env.FIREBASE_CLIENT_EMAIL?.trim();
    const privateKey = env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, "\n").trim();
    if (!projectId) missing.push("FIREBASE_PROJECT_ID");
    if (!clientEmail) missing.push("FIREBASE_CLIENT_EMAIL");
    if (!privateKey) missing.push("FIREBASE_PRIVATE_KEY");
    if (projectId && clientEmail && privateKey) {
      serviceAccount = { projectId, clientEmail, privateKey };
    }
  }

  if (missing.length > 0 || !smtpUser || !smtpPassword || !serviceAccount) {
    return { ok: false, missing };
  }
  const appOrigin =
    parseOrigin(env.APP_ORIGIN) ?? "https://campusduty.vercel.app";
  return { ok: true, config: { smtpUser, smtpPassword, appOrigin, serviceAccount } };
}

/**
 * Rewrite a Firebase action link
 * (https://<project>.firebaseapp.com/__/auth/action?mode=...&oobCode=...)
 * to our premium page (https://campusduty.vercel.app/auth/action?...),
 * keeping every query parameter so the code still works.
 */
export function rewriteActionLink(link: string, appOrigin: string): string {
  const url = new URL(link);
  const origin = new URL(appOrigin);
  url.protocol = origin.protocol;
  url.host = origin.host;
  url.pathname = "/auth/action";
  return url.toString();
}

export function firstNameOf(name: string | null | undefined, email: string): string {
  const clean = (name ?? "").trim().replace(/\s+/g, " ");
  if (clean) return clean.split(" ")[0];
  const local = email.split("@")[0]?.replace(/[._-]+/g, " ").trim();
  if (local) {
    const first = local.split(" ")[0];
    return first.charAt(0).toUpperCase() + first.slice(1);
  }
  return "there";
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export interface AuthEmailContent {
  subject: string;
  html: string;
  text: string;
}

/** Branded email matching the login page: deep green header, logo,
 * white box, green button, first name greeting. Table layout and
 * inline styles only, PNG logo (Gmail blocks SVG). */
export function buildAuthEmail(
  kind: AuthEmailKind,
  input: { firstName: string; link: string; appOrigin: string },
): AuthEmailContent {
  const firstName = escapeHtml(input.firstName);
  const link = escapeHtml(input.link);
  const logo = `${input.appOrigin}/pwa-192x192.png`;
  const isVerify = kind === "verify";
  const subject = isVerify
    ? "Verify your Campus Duty account"
    : "Reset your Campus Duty password";
  const heading = isVerify ? "Verify your email" : "Reset your password";
  const body = isVerify
    ? "Tap the button below to verify your email and finish creating your Campus Duty account."
    : "Tap the button below to choose a new password for your Campus Duty account.";
  const button = isVerify ? "Verify email" : "Reset password";
  const ignore = isVerify
    ? "If you did not create a Campus Duty account, you can ignore this email."
    : "If you did not ask to reset your password, you can ignore this email. Your password stays the same.";

  const eyebrow = isVerify ? "WELCOME TO CAMPUS DUTY" : "ACCOUNT SECURITY";
  const expiry = isVerify
    ? "This link is for your account only. Use it soon to finish setup."
    : "This link is for your account only. Use it soon to set a new password.";
  const html = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${subject}</title><style>@import url('https://fonts.googleapis.com/css2?family=Poppins:wght@400;500;600;700;800&display=swap');</style></head>
<body style="margin:0;padding:0;background:#e7efe8;font-family:'Poppins','Inter',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;-webkit-font-smoothing:antialiased;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${heading} for your Campus Duty account.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#e7efe8;">
<tr><td align="center" style="padding:36px 14px 24px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;box-sizing:border-box;table-layout:fixed;background:#ffffff;border-radius:32px;overflow:hidden;border:1px solid #dce7dd;box-shadow:0 24px 60px rgba(11,61,36,0.16),0 4px 14px rgba(11,61,36,0.08);">
<tr><td align="center" style="background-color:#0b3d24;background-image:radial-gradient(circle,rgba(255,255,255,0.16) 1px,transparent 1.4px);background-size:18px 18px;padding:44px 32px 38px;">
<table role="presentation" cellpadding="0" cellspacing="0"><tr><td align="center" style="background:#ffffff;border:1px solid rgba(255,255,255,0.65);border-radius:24px;padding:6px;box-shadow:0 10px 24px rgba(0,0,0,0.22);">
<img src="${logo}" width="72" height="72" alt="Campus Duty" style="display:block;border:0;border-radius:18px;">
</td></tr></table>
<div style="font-family:'Poppins','Inter',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#ffffff;font-size:28px;line-height:1.12;font-weight:800;letter-spacing:-0.035em;padding-top:20px;">Campus Duty</div>
<table role="presentation" cellpadding="0" cellspacing="0" style="margin-top:16px;"><tr><td align="center" style="border:1px solid rgba(167,243,208,0.45);border-radius:999px;padding:7px 13px;color:#bbf7d0;font-size:10px;line-height:1;font-weight:700;letter-spacing:0.18em;">${eyebrow}</td></tr></table>
</td></tr>
<tr><td style="height:3px;background:#22c55e;font-size:0;line-height:0;">&nbsp;</td></tr>
<tr><td align="center" style="padding:40px 40px 4px;">
<h1 style="font-family:'Poppins','Inter',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;margin:0;color:#111613;font-size:28px;line-height:1.18;font-weight:800;letter-spacing:-0.03em;text-align:center;">${heading}</h1>
<p style="margin:18px auto 0;max-width:420px;color:#4b554e;font-size:15px;line-height:1.75;font-weight:400;letter-spacing:0.005em;text-align:center;">Hi ${firstName},<br>${body}</p>
</td></tr>
<tr><td align="center" style="padding:30px 28px 4px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef6f0;border:1px solid #c3ddc9;border-radius:24px;box-shadow:inset 0 1px 0 rgba(255,255,255,0.7);">
<tr><td align="center" style="padding:32px 24px 28px;">
<a href="${link}" style="font-family:'Poppins','Inter',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;display:inline-block;min-width:220px;max-width:100%;box-sizing:border-box;background:#15803d;color:#ffffff;font-size:15.5px;line-height:1;font-weight:700;letter-spacing:0.01em;text-decoration:none;text-align:center;padding:18px 38px;border-radius:999px;box-shadow:0 12px 26px rgba(21,128,61,0.30),inset 0 1px 0 rgba(255,255,255,0.22);">${button}</a>
<p style="margin:18px auto 0;max-width:360px;color:#637068;font-size:12.5px;line-height:1.6;text-align:center;">${expiry}</p>
</td></tr></table>
</td></tr>
<tr><td style="padding:28px 28px 4px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td style="border-top:1px solid #e6ebe7;font-size:0;">&nbsp;</td>
<td align="center" style="padding:0 12px;color:#98a29a;font-size:10px;font-weight:700;letter-spacing:0.16em;white-space:nowrap;">OR COPY LINK</td>
<td style="border-top:1px solid #e6ebe7;font-size:0;">&nbsp;</td>
</tr></table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:16px;background:#f7f8f7;border:1px solid #e6ebe7;border-radius:14px;">
<tr><td align="center" style="padding:15px 18px;"><a href="${link}" style="color:#15803d;font-size:12px;line-height:1.55;text-decoration:none;word-break:break-all;">${link}</a></td></tr></table>
<p style="margin:20px auto 0;max-width:420px;color:#7a847d;font-size:13px;line-height:1.65;text-align:center;">${ignore}</p>
</td></tr>
<tr><td align="center" style="padding:28px 40px 34px;">
<div style="width:36px;height:3px;border-radius:999px;background:#bbd8c2;margin:0 auto 16px;font-size:0;">&nbsp;</div>
<p style="margin:0;color:#8b958d;font-size:12px;line-height:1.6;text-align:center;">Campus Duty<br><span style="color:#a3ada5;">Classes &middot; Tasks &middot; Attendance &middot; Grades</span></p>
</td></tr>
</table>
<p style="margin:16px 0 0;color:#8fa096;font-size:11px;line-height:1.5;text-align:center;">Automated account email. Please do not reply.</p>
</td></tr></table>
</body></html>`;

  const text = [
    `Hi ${input.firstName},`,
    "",
    body,
    "",
    input.link,
    "",
    ignore,
    "",
    "Campus Duty",
  ].join("\n");

  return { subject, html, text };
}

export interface AuthEmailDeps {
  config: AuthEmailConfig;
  /** Identity Toolkit: generate the raw action link for this email. */
  generateLink: (kind: AuthEmailKind, email: string) => Promise<string>;
  /** Identity Toolkit lookup: display name for the greeting, if any. */
  lookupName: (email: string) => Promise<string | null>;
  /** Send the finished mail. */
  sendMail: (mail: {
    to: string;
    subject: string;
    html: string;
    text: string;
  }) => Promise<void>;
  /** Verify a Firebase ID token (verification mail is self-only). */
  verifyToken: (token: string) => Promise<{ email: string | null } | null>;
}

const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const IDENTITY_TOOLKIT_SCOPE =
  "https://www.googleapis.com/auth/identitytoolkit";

function base64Url(data: string): string {
  return Buffer.from(data, "utf8").toString("base64url");
}

/** Service account JWT (RS256) for the Google OAuth token exchange. */
export function createServiceAccountJwt(
  serviceAccount: AuthEmailConfig["serviceAccount"],
  nowSeconds = Math.floor(Date.now() / 1000),
): string {
  const header = base64Url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = base64Url(
    JSON.stringify({
      iss: serviceAccount.clientEmail,
      scope: IDENTITY_TOOLKIT_SCOPE,
      aud: GOOGLE_TOKEN_URL,
      iat: nowSeconds,
      exp: nowSeconds + 3600,
    }),
  );
  const signer = createSign("RSA-SHA256");
  signer.update(`${header}.${claims}`);
  signer.end();
  const privateKey = serviceAccount.privateKey.replace(/\\n/g, "\n");
  const signature = signer.sign(privateKey).toString("base64url");
  return `${header}.${claims}.${signature}`;
}

export type FetchImpl = typeof fetch;

/** Exchange the service account JWT for a Google access token. */
export async function getGoogleAccessToken(
  serviceAccount: AuthEmailConfig["serviceAccount"],
  fetchImpl: FetchImpl = fetch,
): Promise<string> {
  const assertion = createServiceAccountJwt(serviceAccount);
  const response = await fetchImpl(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }).toString(),
  });
  const data = (await response.json().catch(() => null)) as {
    access_token?: string;
  } | null;
  if (!response.ok || !data?.access_token) {
    throw Object.assign(new Error("google_token_failed"), {
      code: "auth/token-exchange-failed",
    });
  }
  return data.access_token;
}

interface IdentityToolkitError {
  error?: { message?: string; status?: string };
}

async function identityToolkitPost(
  config: AuthEmailConfig,
  accessToken: string,
  method: string,
  body: Record<string, unknown>,
  fetchImpl: FetchImpl,
): Promise<Record<string, unknown>> {
  const url =
    `https://identitytoolkit.googleapis.com/v1/projects/` +
    `${encodeURIComponent(config.serviceAccount.projectId)}/accounts:${method}`;
  const response = await fetchImpl(url, {
    method: "POST",
    headers: {
      authorization: `Bearer ${accessToken}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });
  const data = (await response.json().catch(() => null)) as
    | (Record<string, unknown> & IdentityToolkitError)
    | null;
  if (!response.ok) {
    const message = data?.error?.message ?? "";
    // Preserve the old Admin SDK code so reset stays generic.
    const code =
      message.includes("EMAIL_NOT_FOUND") || message.includes("USER_NOT_FOUND")
        ? "auth/user-not-found"
        : "auth/identity-toolkit-failed";
    throw Object.assign(new Error(message || "identity_toolkit_failed"), {
      code,
    });
  }
  return data ?? {};
}

/** sendOobCode with returnOobLink: link returned, no Firebase mail sent. */
export async function generateActionLink(
  config: AuthEmailConfig,
  kind: AuthEmailKind,
  email: string,
  fetchImpl: FetchImpl = fetch,
): Promise<string> {
  const accessToken = await getGoogleAccessToken(
    config.serviceAccount,
    fetchImpl,
  );
  const data = await identityToolkitPost(
    config,
    accessToken,
    "sendOobCode",
    {
      requestType: kind === "verify" ? "VERIFY_EMAIL" : "PASSWORD_RESET",
      email,
      continueUrl: `${config.appOrigin}/login`,
      returnOobLink: true,
    },
    fetchImpl,
  );
  const link = typeof data.oobLink === "string" ? data.oobLink : "";
  if (!link) {
    throw Object.assign(new Error("oob_link_missing"), {
      code: "auth/identity-toolkit-failed",
    });
  }
  return link;
}

/** Display name via Identity Toolkit accounts:lookup, best effort. */
export async function lookupDisplayName(
  config: AuthEmailConfig,
  email: string,
  fetchImpl: FetchImpl = fetch,
): Promise<string | null> {
  try {
    const accessToken = await getGoogleAccessToken(
      config.serviceAccount,
      fetchImpl,
    );
    const data = await identityToolkitPost(
      config,
      accessToken,
      "lookup",
      { email: [email] },
      fetchImpl,
    );
    const users = data.users as Array<{ displayName?: string }> | undefined;
    return users?.[0]?.displayName ?? null;
  } catch {
    return null;
  }
}

async function defaultDeps(config: AuthEmailConfig): Promise<AuthEmailDeps> {
  const nodemailer = await import("nodemailer");
  const transporter = nodemailer.createTransport({
    service: "gmail",
    auth: { user: config.smtpUser, pass: config.smtpPassword },
  });
  return {
    config,
    generateLink: (kind, email) => generateActionLink(config, kind, email),
    lookupName: (email) => lookupDisplayName(config, email),
    sendMail: async (mail) => {
      await transporter.sendMail({
        from: `"Campus Duty" <${config.smtpUser}>`,
        ...mail,
      });
    },
    verifyToken: async (token) => {
      const claims = await verifyFirebaseIdToken(token);
      return claims ? { email: claims.email } : null;
    },
  };
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Small in-memory throttle: 5 mails per email per hour per instance.
const sentAt = new Map<string, number[]>();
export function throttled(email: string, now = Date.now()): boolean {
  const list = (sentAt.get(email) ?? []).filter((t) => now - t < 60 * 60 * 1000);
  if (list.length >= 5) {
    sentAt.set(email, list);
    return true;
  }
  list.push(now);
  sentAt.set(email, list);
  return false;
}

export async function sendAuthEmail(
  deps: AuthEmailDeps,
  kind: AuthEmailKind,
  email: string,
  nameHint?: string | null,
): Promise<void> {
  const rawLink = await deps.generateLink(kind, email);
  const link = rewriteActionLink(rawLink, deps.config.appOrigin);
  const name = nameHint ?? (await deps.lookupName(email));
  const content = buildAuthEmail(kind, {
    firstName: firstNameOf(name, email),
    link,
    appOrigin: deps.config.appOrigin,
  });
  await deps.sendMail({ to: email, ...content });
}

/**
 * POST /api/auth/forgot-password with action "send-verify" or
 * "send-reset" (merged into that function to stay at 12 Vercel
 * functions). Reset answers generically so account existence is
 * never revealed. Verification requires the signed-in user's own
 * Firebase ID token.
 */
export function createAuthEmailHandler(
  depsOverride?: AuthEmailDeps,
  env: Env = process.env,
) {
  return async (req: ApiRequest, res: ApiResponse): Promise<void> => {
    if (req.method !== "POST") return methodNotAllowed(res, "POST");
    const origin = req.headers.origin;
    const appOrigin = parseOrigin(env.APP_ORIGIN);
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
    const kind: AuthEmailKind | null =
      input.action === "send-verify"
        ? "verify"
        : input.action === "send-reset"
          ? "reset"
          : null;
    if (!kind) return send(res, 400, { error: "invalid_action" });
    const email =
      typeof input.email === "string" ? input.email.trim().toLowerCase() : "";
    if (!EMAIL_RE.test(email)) {
      return send(res, 400, { error: "invalid_email" });
    }

    let deps = depsOverride;
    if (!deps) {
      const configured = authEmailConfig(env);
      if (configured.ok === false) {
        return send(res, 503, {
          error: "email_not_configured",
          message: "Premium auth email is not configured yet.",
          missing: configured.missing,
        });
      }
      deps = await defaultDeps(configured.config);
    }

    if (kind === "verify") {
      const header = req.headers.authorization;
      const token =
        typeof header === "string" && header.startsWith("Bearer ")
          ? header.slice("Bearer ".length)
          : "";
      const claims = token ? await deps.verifyToken(token).catch(() => null) : null;
      if (!claims || claims.email?.toLowerCase() !== email) {
        return send(res, 401, { error: "unauthorized" });
      }
    }

    if (throttled(email)) {
      // Same generic success shape; mail simply is not resent yet.
      return send(res, 200, { ok: true, throttled: true });
    }

    try {
      const nameHint =
        typeof input.name === "string" ? input.name : null;
      await sendAuthEmail(deps, kind, email, nameHint);
      return send(res, 200, { ok: true });
    } catch (error) {
      const code = (error as { code?: string }).code ?? "";
      // Unknown account on reset: generic success, no reveal.
      if (kind === "reset" && code === "auth/user-not-found") {
        return send(res, 200, { ok: true });
      }
      return send(res, 502, {
        error: "email_send_failed",
        message: "Email could not be sent. Please try again.",
      });
    }
  };
}
