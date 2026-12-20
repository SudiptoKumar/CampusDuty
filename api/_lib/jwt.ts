// Local JWT claim checks before server verification with Supabase.
// Signature is verified by supabase.auth.getUser in auth.ts; these
// checks reject wrong issuer/audience/expired/malformed early.
export interface JwtClaims { iss?: string; aud?: string | string[]; exp?: number; sub?: string }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function decodeClaims(token: string): JwtClaims | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try {
    const json = Buffer.from(parts[1].replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");
    return JSON.parse(json) as JwtClaims;
  } catch { return null; }
}
export function validateClaims(token: string, supabaseUrl: string, nowSec = Math.floor(Date.now() / 1000)): { ok: true; sub: string } | { ok: false; reason: string } {
  const c = decodeClaims(token);
  if (!c) return { ok: false, reason: "malformed" };
  const expectedIss = `${supabaseUrl.replace(/\/$/, "")}/auth/v1`;
  if (c.iss !== expectedIss) return { ok: false, reason: "issuer" };
  const auds = Array.isArray(c.aud) ? c.aud : [c.aud];
  if (!auds.includes("authenticated")) return { ok: false, reason: "audience" };
  if (typeof c.exp !== "number" || c.exp <= nowSec) return { ok: false, reason: "expired" };
  if (!c.sub || !UUID.test(c.sub)) return { ok: false, reason: "subject" };
  return { ok: true, sub: c.sub };
}
