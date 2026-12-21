// Better Auth catch-all handler for Vercel Functions (Stage 1.8).
// Serves /api/auth/* (sign-up/email, sign-in/email, sign-out,
// get-session, verify-email, request-password-reset, reset-password,
// send-verification-email). Session probe is get-session here plus
// /api/bootstrap (no separate session function: 12-function limit).
//
// Wrapper responsibilities beyond Better Auth itself:
// - Origin allowlist on mutating requests (CSRF defence in depth;
//   Better Auth's own origin/fetch-metadata checks stay enabled).
// - Honest 503 not_configured with missing env NAMES when auth env is
//   absent, instead of a stack trace.
// - Private no-store cache headers on every auth response.
import type { IncomingMessage, ServerResponse } from "node:http";
import {
  AuthNotConfiguredError,
  getCampusAuth,
  isTrustedOrigin,
  trustedOriginsFor,
} from "../_lib/better-auth.js";
import type { CampusAuth } from "../_lib/better-auth.js";
import { MAX_BODY_BYTES } from "../_lib/security.js";

// Raw body is read by the Node adapter below; Vercel must not parse it.
export const config = { api: { bodyParser: false } };

const MUTATING = new Set(["POST", "PUT", "PATCH", "DELETE"]);

function jsonError(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

/**
 * Web-standard handler factory (unit-tested with synthetic requests).
 * `trustedOrigins` is the APP_ORIGIN/BETTER_AUTH_URL allowlist.
 */
export function createAuthHandler(
  auth: Pick<CampusAuth, "handler">,
  trustedOrigins: string[],
): (request: Request) => Promise<Response> {
  return async (request) => {
    if (MUTATING.has(request.method)) {
      const origin = request.headers.get("origin");
      // Browsers always send Origin on mutating fetch/form posts. A
      // present-but-untrusted Origin is rejected here; an absent one
      // (non-browser client) falls through to Better Auth's checks.
      if (origin && !isTrustedOrigin(origin, trustedOrigins)) {
        return jsonError(403, { error: "origin_not_allowed" });
      }
      const length = Number(request.headers.get("content-length") ?? 0);
      if (length > MAX_BODY_BYTES) {
        return jsonError(413, { error: "payload_too_large" });
      }
    }
    const response = await auth.handler(request);
    const headers = new Headers(response.headers);
    headers.set("Cache-Control", "private, no-store");
    headers.set("X-Content-Type-Options", "nosniff");
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  };
}

type NodeRequest = IncomingMessage & { body?: unknown };

async function toWebRequest(req: NodeRequest): Promise<Request> {
  const host = req.headers.host ?? "localhost";
  const proto =
    (req.headers["x-forwarded-proto"] as string | undefined) ?? "https";
  const url = new URL(req.url ?? "/api/auth", `${proto}://${host}`);
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) {
    if (Array.isArray(value)) {
      for (const v of value) headers.append(name, v);
    } else if (value !== undefined) {
      headers.set(name, value);
    }
  }
  const method = req.method ?? "GET";
  let body: string | undefined;
  if (MUTATING.has(method)) {
    if (typeof req.body === "string") body = req.body;
    else if (req.body != null) body = JSON.stringify(req.body);
    else {
      const chunks: Buffer[] = [];
      for await (const chunk of req) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      }
      body = Buffer.concat(chunks).toString("utf8") || undefined;
    }
  }
  return new Request(url, { method, headers, body });
}

async function writeWebResponse(
  res: ServerResponse,
  response: Response,
): Promise<void> {
  res.statusCode = response.status;
  response.headers.forEach((value, name) => {
    if (name.toLowerCase() !== "set-cookie") res.setHeader(name, value);
  });
  const setCookies =
    typeof response.headers.getSetCookie === "function"
      ? response.headers.getSetCookie()
      : [];
  if (setCookies.length > 0) res.setHeader("set-cookie", setCookies);
  res.end(Buffer.from(await response.arrayBuffer()));
}

export default async function handler(
  req: NodeRequest,
  res: ServerResponse,
): Promise<void> {
  let auth: CampusAuth;
  try {
    auth = getCampusAuth();
  } catch (error) {
    if (error instanceof AuthNotConfiguredError) {
      await writeWebResponse(
        res,
        jsonError(503, { error: "not_configured", missing: error.missing }),
      );
      return;
    }
    throw error;
  }
  // missingAuthEnv (inside getCampusAuth) guarantees APP_ORIGIN and
  // BETTER_AUTH_URL are both set and origin-equal: one trusted origin.
  const appOrigin = process.env.APP_ORIGIN ?? "";
  const trusted = trustedOriginsFor({ baseURL: appOrigin, appOrigin });
  const response = await createAuthHandler(auth, trusted)(
    await toWebRequest(req),
  );
  await writeWebResponse(res, response);
}
