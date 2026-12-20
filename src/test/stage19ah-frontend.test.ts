// Stage 1.9A-H frontend: permission fallback, password minimum,
// signup verification routing helpers, mutation + sign-out transport.
import { afterEach, describe, expect, it, vi } from "vitest";
import { apiFetch, ApiError } from "@/lib/api";
import { resolveRole, roleHasPermission } from "@/hooks/usePermission";
import {
  authErrorMessage,
  requestSignOut,
  signUpNeedsVerification,
  EMAIL_NOT_VERIFIED_MESSAGE,
} from "@/features/auth/AuthProvider";
import {
  MIN_PASSWORD_LENGTH,
  isPasswordLongEnough,
  passwordStrength,
} from "@/lib/password";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("usePermission role resolution (no student fallback)", () => {
  it("no roles / unknown roles resolve to null, never student", () => {
    expect(resolveRole(undefined)).toBeNull();
    expect(resolveRole(null)).toBeNull();
    expect(resolveRole([])).toBeNull();
    expect(resolveRole(["mystery"])).toBeNull();
    // isStudent is `role === 'student'`, so a role-less account is not one.
    expect(resolveRole([]) === "student").toBe(false);
  });

  it("highest known role wins", () => {
    expect(resolveRole(["student"])).toBe("student");
    expect(resolveRole(["student", "cr"])).toBe("cr");
    expect(resolveRole(["student", "admin", "cr"])).toBe("admin");
    expect(resolveRole(["admin", "super_admin"])).toBe("super_admin");
  });

  it("null role has no permission at any level", () => {
    for (const required of ["student", "cr", "admin", "super_admin"] as const) {
      expect(roleHasPermission(null, required)).toBe(false);
      expect(roleHasPermission(undefined, required)).toBe(false);
    }
    expect(roleHasPermission(null, ["student", "cr"])).toBe(false);
  });

  it("hierarchy still applies for real roles", () => {
    expect(roleHasPermission("student", "student")).toBe(true);
    expect(roleHasPermission("student", "cr")).toBe(false);
    expect(roleHasPermission("admin", "cr")).toBe(true);
    expect(roleHasPermission("cr", ["admin", "super_admin"])).toBe(false);
  });

  it("role_pending profile error surfaces as a typed ApiError", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ error: "role_pending" }, 403)),
    );
    const err = await apiFetch("/api/profile").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).status).toBe(403);
    expect((err as ApiError).code).toBe("role_pending");
    expect((err as ApiError).message).toMatch(/pending approval/i);
  });
});

describe("signup password minimum is 8 everywhere", () => {
  it("validation boundary", () => {
    expect(MIN_PASSWORD_LENGTH).toBe(8);
    expect(isPasswordLongEnough("1234567")).toBe(false);
    expect(isPasswordLongEnough("12345678")).toBe(true);
  });

  it("strength meter aligns with the minimum", () => {
    expect(passwordStrength("123456")).toBe("weak");
    expect(passwordStrength("1234567")).toBe("weak");
    expect(passwordStrength("12345678")).toBe("medium");
    expect(passwordStrength("123456789012")).toBe("strong");
  });
});

describe("signup verification / login unverified message", () => {
  it("no session issued means verification is needed", () => {
    expect(signUpNeedsVerification({ token: null, user: { emailVerified: false } })).toBe(true);
    expect(signUpNeedsVerification({ token: null })).toBe(true);
    expect(signUpNeedsVerification({ user: { emailVerified: false } })).toBe(true);
  });

  it("verified signup with a session does not need verification", () => {
    expect(signUpNeedsVerification({ token: "tok", user: { emailVerified: true } })).toBe(false);
    // Session issued without a verification gate: not needs-verification.
    expect(signUpNeedsVerification({ token: "tok", user: { emailVerified: false } })).toBe(false);
    expect(signUpNeedsVerification(null)).toBe(false);
    expect(signUpNeedsVerification(undefined)).toBe(false);
  });

  it("unverified login error is a clear check-your-email message", () => {
    expect(authErrorMessage(403, { code: "EMAIL_NOT_VERIFIED" })).toBe(
      EMAIL_NOT_VERIFIED_MESSAGE,
    );
    expect(authErrorMessage(403, { message: "Email not verified" })).toBe(
      EMAIL_NOT_VERIFIED_MESSAGE,
    );
    expect(authErrorMessage(401, { message: "Invalid email or password" })).toBe(
      "Invalid email or password",
    );
  });
});

describe("apiFetch mutations + sign-out transport", () => {
  it.each(["POST", "PATCH", "DELETE"] as const)(
    "%s sends same-origin credentials and JSON body",
    async (method) => {
      const fetchMock = vi.fn(async () => jsonResponse({ ok: true }));
      vi.stubGlobal("fetch", fetchMock);

      await apiFetch("/api/tasks/1", { method, body: { title: "x" } });

      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [path, init] = fetchMock.mock.calls[0] as unknown as [
        string,
        RequestInit,
      ];
      expect(path).toBe("/api/tasks/1");
      expect(init.method).toBe(method);
      expect(init.credentials).toBe("same-origin");
      expect(init.headers).toEqual({ "Content-Type": "application/json" });
      expect(init.body).toBe(JSON.stringify({ title: "x" }));
    },
  );

  it("bodyless DELETE still sends credentials, no JSON body", async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ ok: true }));
    vi.stubGlobal("fetch", fetchMock);

    await apiFetch("/api/tasks/1", { method: "DELETE" });

    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(init.method).toBe("DELETE");
    expect(init.credentials).toBe("same-origin");
    expect(init.body).toBeUndefined();
  });

  it("sign-out is a POST to /api/auth/sign-out with same-origin credentials", async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ success: true }));
    await requestSignOut(fetchMock as unknown as typeof fetch);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [path, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(path).toBe("/api/auth/sign-out");
    expect(init.method).toBe("POST");
    expect(init.credentials).toBe("same-origin");
    expect(init.body).toBe(JSON.stringify({}));
  });
});
