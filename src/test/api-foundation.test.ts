import { afterEach, describe, expect, it } from "vitest";
import health from "../../api/health";
import session from "../../api/bootstrap";
import { bearerToken } from "../../api/_lib/auth";
import { taskCreateSchema, taskPatchSchema } from "../../api/_lib/validate";

function mockRes() {
  const state: { status: number; body: unknown } = { status: 0, body: null };
  const res = {
    status(code: number) {
      state.status = code;
      return res;
    },
    json(body: unknown) {
      state.body = body;
    },
    setHeader() {},
  };
  return { res, state };
}

const saved = { ...process.env };
afterEach(() => {
  process.env = { ...saved };
});

describe("api foundation", () => {
  it("health reports not_configured without server env", async () => {
    delete process.env.DATABASE_URL;
    delete process.env.AUTH_DATABASE_URL;
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_ANON_KEY;
    const { res, state } = mockRes();
    await health({ method: "GET", headers: {} }, res);
    expect(state.status).toBe(503);
    expect(state.body).toMatchObject({ status: "not_configured" });
  });

  it("bootstrap returns 401 with no bearer token", async () => {
    process.env.SUPABASE_URL = "https://example.supabase.co";
    process.env.SUPABASE_ANON_KEY = "publishable-test-key";
    const { res, state } = mockRes();
    await session({ method: "GET", headers: {} }, res);
    expect(state.status).toBe(401);
  });

  it("bootstrap defaults to better-auth: no cookie is 401, no Supabase fallback", async () => {
    delete process.env.AUTH_MODE;
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_ANON_KEY;
    const { res, state } = mockRes();
    await session({ method: "GET", headers: {} }, res);
    expect(state.status).toBe(401);
  });

  it("explicit legacy mode returns 503 when Supabase env is missing", async () => {
    process.env.AUTH_MODE = "legacy";
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_ANON_KEY;
    delete process.env.SUPABASE_PUBLISHABLE_KEY;
    const { res, state } = mockRes();
    await session({ method: "GET", headers: {} }, res);
    expect(state.status).toBe(503);
  });

  it("bearer token parsing rejects missing and empty tokens", () => {
    expect(bearerToken({ headers: {} })).toBeNull();
    expect(bearerToken({ headers: { authorization: "Bearer " } })).toBeNull();
    expect(bearerToken({ headers: { authorization: "Bearer abc" } })).toBe("abc");
  });

  it("task validation accepts a valid task and rejects bad input", () => {
    expect(
      taskCreateSchema.safeParse({ title: "Read chapter 4", dueDate: "2026-12-21" })
        .success,
    ).toBe(true);
    expect(
      taskCreateSchema.safeParse({ title: "", dueDate: "21-12-2026" }).success,
    ).toBe(false);
    expect(
      taskCreateSchema.safeParse({
        title: "x",
        dueDate: "2026-12-21",
        userId: "spoofed",
      }).success,
    ).toBe(false);
    expect(taskPatchSchema.safeParse({}).success).toBe(false);
    expect(taskPatchSchema.safeParse({ isCompleted: true }).success).toBe(true);
  });
});
