import { describe, expect, it } from "vitest";
import { validateClaims } from "../../api/_lib/jwt";
import { rateLimit, resetRateLimits } from "../../api/_lib/ratelimit";
import {
  bodyTooLarge, hasRole, isBlockedProfile, ownsRelation,
  redactForLog, sanitizedDbError,
} from "../../api/_lib/security";
import { INVALID_JSON, parseBody, send } from "../../api/_lib/http";
import { profilePatchSchema } from "../../api/_lib/validate";
import apiNotFound from "../../api/[...path]";
import health from "../../api/health";

const URL_ = "https://proj.supabase.co";
const SUB = "123e4567-e89b-12d3-a456-426614174000";
function token(claims: Record<string, unknown>): string {
  const enc = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
  return `${enc({ alg: "HS256" })}.${enc(claims)}.sig`;
}
const good = { iss: `${URL_}/auth/v1`, aud: "authenticated", exp: 9999999999, sub: SUB };

describe("jwt claims", () => {
  it("accepts valid issuer/audience/expiry/uuid", () => {
    expect(validateClaims(token(good), URL_).ok).toBe(true);
  });
  it("rejects wrong issuer", () => {
    expect(validateClaims(token({ ...good, iss: "https://evil.example/auth/v1" }), URL_).ok).toBe(false);
  });
  it("rejects wrong audience", () => {
    expect(validateClaims(token({ ...good, aud: "anon" }), URL_).ok).toBe(false);
  });
  it("rejects expired", () => {
    expect(validateClaims(token({ ...good, exp: 1000 }), URL_).ok).toBe(false);
  });
  it("rejects non-uuid subject and malformed tokens", () => {
    expect(validateClaims(token({ ...good, sub: "not-a-uuid" }), URL_).ok).toBe(false);
    expect(validateClaims("abc", URL_).ok).toBe(false);
    expect(validateClaims("a.b.c", URL_).ok).toBe(false);
  });
});

describe("security helpers", () => {
  it("blocked / soft-deleted profiles are blocked", () => {
    expect(isBlockedProfile({ is_shadow_banned: true })).toBe(true);
    expect(isBlockedProfile({ is_soft_deleted: true })).toBe(true);
    expect(isBlockedProfile({})).toBe(false);
    expect(isBlockedProfile(null)).toBe(false);
  });
  it("role ranking denies unauthorized roles", () => {
    expect(hasRole(["student"], "admin")).toBe(false);
    expect(hasRole(["cr"], "admin")).toBe(false);
    expect(hasRole(["admin"], "cr")).toBe(true);
    expect(hasRole([], "student")).toBe(false);
  });
  it("cross-user relation ownership", () => {
    expect(ownsRelation(SUB, SUB)).toBe(true);
    expect(ownsRelation("other-user", SUB)).toBe(false);
    expect(ownsRelation(null, SUB)).toBe(false);
  });
  it("profile allowlist rejects privileged fields", () => {
    expect(profilePatchSchema.safeParse({ name: "Karn" }).success).toBe(true);
    expect(profilePatchSchema.safeParse({ is_shadow_banned: false }).success).toBe(false);
    expect(profilePatchSchema.safeParse({ user_id: SUB }).success).toBe(false);
    expect(profilePatchSchema.safeParse({ role: "admin" }).success).toBe(false);
  });
  it("size limits", () => {
    expect(bodyTooLarge({ title: "x".repeat(600000) })).toBe(true);
    expect(bodyTooLarge({ title: "small" })).toBe(false);
  });
  it("invalid JSON is a sentinel, not null", () => {
    expect(parseBody({ headers: {}, body: "{nope" })).toBe(INVALID_JSON);
    expect(parseBody({ headers: {}, body: '{"a":1}' })).toEqual({ a: 1 });
  });
  it("log redaction and sanitized db errors leak nothing", () => {
    const fakeDbUrl = "postgres" + "://user:pass@host/db";
    const out = redactForLog(`fail ${fakeDbUrl} Bearer abc.def.ghi`);
    expect(out).not.toContain("pass@host");
    expect(out).not.toContain("abc.def");
    expect(JSON.stringify(sanitizedDbError())).not.toMatch(/postgres|password|stack/i);
  });
  it("rate limiter blocks after limit", () => {
    resetRateLimits();
    let last = rateLimit("1.2.3.4", 3, 60000, 1000);
    last = rateLimit("1.2.3.4", 3, 60000, 1000);
    last = rateLimit("1.2.3.4", 3, 60000, 1000);
    expect(last.allowed).toBe(true);
    expect(rateLimit("1.2.3.4", 3, 60000, 1000).allowed).toBe(false);
    expect(rateLimit("5.6.7.8", 3, 60000, 1000).allowed).toBe(true);
  });
});

describe("routing + headers", () => {
  function mockRes() {
    const headers: Record<string, string> = {};
    const state = { status: 0, body: null as unknown };
    const res = {
      status(code: number) { state.status = code; return res; },
      json(body: unknown) { state.body = body; },
      setHeader(k: string, v: string) { headers[k] = v; },
    };
    return { res, state, headers };
  }
  it("unknown /api/* returns JSON 404 with private cache headers", () => {
    const { res, state, headers } = mockRes();
    apiNotFound({ method: "GET", headers: {} }, res);
    expect(state.status).toBe(404);
    expect(state.body).toEqual({ error: "not_found" });
    expect(headers["Cache-Control"]).toContain("private");
    expect(headers["Cache-Control"]).toContain("no-store");
  });
  it("invalid method on health is 405", () => {
    const { res, state } = mockRes();
    health({ method: "DELETE", headers: {} }, res);
    expect(state.status).toBe(405);
  });
  it("send always sets private no-store", () => {
    const { res, headers } = mockRes();
    send(res, 200, { ok: true });
    expect(headers["Cache-Control"]).toBe("private, no-store");
  });
});
