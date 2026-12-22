// Minimal Vercel Function request/response shapes (no extra dependency).
export interface ApiRequest {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  query?: Record<string, string | string[] | undefined>;
  body?: unknown;
  url?: string;
}

export interface ApiResponse {
  status(code: number): ApiResponse;
  json(body: unknown): void;
  setHeader(name: string, value: string): void;
}

export function send(
  res: ApiResponse,
  status: number,
  body: Record<string, unknown>,
): void {
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("Vary", "Authorization");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.status(status).json(body);
}

export function methodNotAllowed(res: ApiResponse, allow: string): void {
  res.setHeader("Allow", allow);
  send(res, 405, { error: "method_not_allowed" });
}

export function notConfigured(res: ApiResponse, missing: string[]): void {
  send(res, 503, {
    error: "not_configured",
    message: "Server database is not configured yet.",
    missing,
  });
}

export const INVALID_JSON = Symbol("invalid_json");
export function parseBody(req: ApiRequest): unknown {
  if (typeof req.body === "string") {
    try {
      return JSON.parse(req.body);
    } catch {
      return INVALID_JSON;
    }
  }
  return req.body ?? null;
}
export function clientKey(req: ApiRequest): string {
  const fwd = req.headers["x-forwarded-for"];
  const ip = (Array.isArray(fwd) ? fwd[0] : fwd)?.split(",")[0]?.trim();
  return ip || "unknown";
}
