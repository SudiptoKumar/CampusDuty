// @vitest-environment node
// Stage 1.9A-H backend: mutation origin guard, strict auth origins,
// Brevo durable outbox (mock fetch + mock pool, NO real send),
// readiness health, bootstrap state. Synthetic values only.
import { describe, expect, it, vi } from "vitest";
import bootstrap from "../../api/bootstrap";
import { buildBootstrap, permissionsForRoles } from "../../api/_lib/bootstrap";
import { missingAuthEnv } from "../../api/_lib/better-auth";
import {
  BrevoEmailTransport,
  PgEmailOutbox,
  dedupeKeyFor,
  isAllowlistedRecipient,
  missingEmailEnv,
  parseAllowlist,
  selectEmailTransport,
} from "../../api/_lib/email-transport";
import type {
  AuthEmailMessage,
  FetchLike,
} from "../../api/_lib/email-transport";
import { guardRequest, mutationOriginAllowed } from "../../api/_lib/guard";
import { evaluateHealth } from "../../api/_lib/health";
import type { ApiRequest } from "../../api/_lib/http";

const ORIGIN = "https://campusduty.example";
const MESSAGE: AuthEmailMessage = {
  kind: "verification",
  to: "person@example.test",
  url: "https://campusduty.example/verify?token=synthetic-token",
  token: "synthetic-token",
  userId: "00000000-0000-4000-8000-000000000001",
};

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

describe("mutation origin guard", () => {
  const env = { APP_ORIGIN: ORIGIN, APP_ENV: "production" };
  const req = (method: string, origin?: string): ApiRequest => ({
    method,
    headers: origin ? { origin } : {},
  });

  it("requires exact Origin match on mutations when APP_ORIGIN is set", () => {
    expect(mutationOriginAllowed(req("POST", ORIGIN), env)).toBe(true);
    expect(mutationOriginAllowed(req("PATCH", ORIGIN), env)).toBe(true);
    expect(mutationOriginAllowed(req("DELETE", ORIGIN), env)).toBe(true);
    expect(mutationOriginAllowed(req("POST", "https://evil.example"), env)).toBe(false);
    expect(mutationOriginAllowed(req("POST"), env)).toBe(false);
    expect(mutationOriginAllowed(req("PUT", `${ORIGIN}/path`), env)).toBe(false);
  });

  it("safe methods pass; preview/production without APP_ORIGIN fail closed", () => {
    expect(mutationOriginAllowed(req("GET"), env)).toBe(true);
    expect(mutationOriginAllowed(req("POST", ORIGIN), { APP_ENV: "preview" })).toBe(false);
    expect(mutationOriginAllowed(req("POST"), { APP_ENV: "production" })).toBe(false);
    expect(mutationOriginAllowed(req("POST"), { APP_ENV: "test" })).toBe(true);
    expect(mutationOriginAllowed(req("POST"), {})).toBe(true);
  });

  it("guardRequest answers 403 origin_not_allowed", () => {
    const { res, state } = mockRes();
    expect(guardRequest(req("POST", "https://evil.example"), res, env)).toBe(false);
    expect(state.status).toBe(403);
    expect(state.body).toEqual({ error: "origin_not_allowed" });
  });
});

describe("strict auth origins", () => {
  const base = { AUTH_DATABASE_URL: "postgres://synthetic", BETTER_AUTH_SECRET: "synthetic" };
  it("requires both APP_ORIGIN and BETTER_AUTH_URL, origin-equal", () => {
    expect(missingAuthEnv({ ...base })).toEqual(["APP_ORIGIN", "BETTER_AUTH_URL"]);
    expect(missingAuthEnv({ ...base, APP_ORIGIN: ORIGIN })).toEqual(["BETTER_AUTH_URL"]);
    expect(
      missingAuthEnv({ ...base, APP_ORIGIN: ORIGIN, BETTER_AUTH_URL: `${ORIGIN}/` }),
    ).toEqual([]);
    expect(
      missingAuthEnv({
        ...base,
        APP_ORIGIN: ORIGIN,
        BETTER_AUTH_URL: "https://other.example",
      }),
    ).toEqual(["APP_ORIGIN!=BETTER_AUTH_URL"]);
    expect(
      missingAuthEnv({ ...base, APP_ORIGIN: `${ORIGIN}/api`, BETTER_AUTH_URL: ORIGIN }),
    ).toEqual(["APP_ORIGIN"]);
  });
});

describe("email env + preview allowlist", () => {
  it("brevo requires key/from/name; preview also requires allowlist", () => {
    expect(missingEmailEnv({ AUTH_EMAIL_TRANSPORT: "brevo" })).toEqual([
      "BREVO_API_KEY",
      "AUTH_EMAIL_FROM",
      "AUTH_EMAIL_FROM_NAME",
    ]);
    const configured = {
      AUTH_EMAIL_TRANSPORT: "brevo",
      BREVO_API_KEY: "synthetic",
      AUTH_EMAIL_FROM: "no-reply@example.test",
      AUTH_EMAIL_FROM_NAME: "Campus Duty",
    };
    expect(missingEmailEnv({ ...configured, APP_ENV: "production" })).toEqual([]);
    expect(missingEmailEnv({ ...configured, APP_ENV: "preview" })).toEqual([
      "AUTH_EMAIL_ALLOWLIST",
    ]);
    expect(
      missingEmailEnv({
        ...configured,
        APP_ENV: "preview",
        AUTH_EMAIL_ALLOWLIST: "@example.test",
      }),
    ).toEqual([]);
    expect(missingEmailEnv({ APP_ENV: "production" })).toEqual(["AUTH_EMAIL_TRANSPORT"]);
    expect(
      missingEmailEnv({ APP_ENV: "production", AUTH_EMAIL_TRANSPORT: "capture" }),
    ).toEqual(["AUTH_EMAIL_TRANSPORT"]);
    expect(missingEmailEnv({ AUTH_EMAIL_TRANSPORT: "pigeon" })).toEqual([
      "AUTH_EMAIL_TRANSPORT",
    ]);
  });

  it("allowlist matches exact address and domains, nothing else", () => {
    const list = parseAllowlist(" Person@Example.test, @campus.example, plain.example ");
    expect(isAllowlistedRecipient("person@example.test", list)).toBe(true);
    expect(isAllowlistedRecipient("anyone@campus.example", list)).toBe(true);
    expect(isAllowlistedRecipient("anyone@plain.example", list)).toBe(true);
    expect(isAllowlistedRecipient("anyone@other.example", list)).toBe(false);
    expect(isAllowlistedRecipient("person@example.test.evil.example", list)).toBe(false);
    expect(isAllowlistedRecipient("not-an-email", list)).toBe(false);
  });
});

/** Scripted outbox pool: records every query, simulates dedupe rows. */
function fakePool(existingStatus?: string) {
  const queries: { text: string; params?: unknown[] }[] = [];
  const pool = {
    queries,
    query: vi.fn(async (text: string, params?: unknown[]) => {
      queries.push({ text, params });
      if (text.includes("INSERT INTO auth.email_outbox")) {
        return {
          rows: [{ id: "outbox-1", status: existingStatus ?? params?.[5], attempts: 0 }],
        };
      }
      if (text.includes("status = 'sending'")) return { rows: [{ attempts: 1 }] };
      return { rows: [] };
    }),
  };
  return pool;
}

const brevoConfig = {
  apiKey: "synthetic-key",
  fromEmail: "no-reply@example.test",
  fromName: "Campus Duty",
  replyTo: "support@example.test",
  allowlist: [] as string[],
  appEnv: "production",
};

describe("brevo transport (mock fetch, durable outbox first)", () => {
  it("enqueues, sends plain+html with no tracking fields, marks sent", async () => {
    const pool = fakePool();
    const order: string[] = [];
    pool.query.mockImplementation(async (text: string, params?: unknown[]) => {
      order.push(text.includes("INSERT") ? "enqueue" : "update");
      pool.queries.push({ text, params });
      if (text.includes("INSERT INTO auth.email_outbox")) {
        return { rows: [{ id: "outbox-1", status: "queued", attempts: 0 }] };
      }
      if (text.includes("status = 'sending'")) return { rows: [{ attempts: 1 }] };
      return { rows: [] };
    });
    const fetchFn = vi.fn<FetchLike>(async () => {
      order.push("fetch");
      return { ok: true, status: 201, json: async () => ({ messageId: "<msg-1>" }) };
    });
    const transport = new BrevoEmailTransport(brevoConfig, pool, fetchFn);
    await transport.send(MESSAGE);

    expect(order[0]).toBe("enqueue");
    expect(order).toContain("fetch");
    expect(fetchFn).toHaveBeenCalledTimes(1);
    const [url, init] = fetchFn.mock.calls[0];
    expect(url).toBe("https://api.brevo.com/v3/smtp/email");
    expect(init.headers["api-key"]).toBe("synthetic-key");
    const payload = JSON.parse(init.body) as Record<string, unknown>;
    expect(payload.sender).toEqual({ email: "no-reply@example.test", name: "Campus Duty" });
    expect(payload.to).toEqual([{ email: "person@example.test" }]);
    expect(payload.replyTo).toEqual({ email: "support@example.test" });
    expect(String(payload.textContent)).toContain(MESSAGE.url);
    expect(String(payload.htmlContent)).toContain("Verify email");
    expect(payload).not.toHaveProperty("tags");
    expect(payload).not.toHaveProperty("params");
    expect(JSON.stringify(payload)).not.toMatch(/track/i);

    const insert = pool.queries[0];
    expect(insert.params?.[5]).toBe("queued");
    expect(insert.params?.[6]).toBe(dedupeKeyFor(MESSAGE));
    const sentUpdate = pool.queries.find((q) => q.text.includes("status = 'sent'"));
    expect(sentUpdate?.params).toEqual(["outbox-1", "<msg-1>"]);
  });

  it("already-sent dedupe row never calls the provider again", async () => {
    const pool = fakePool("sent");
    const fetchFn = vi.fn<FetchLike>(async () => {
      throw new Error("must not be called");
    });
    await new BrevoEmailTransport(brevoConfig, pool, fetchFn).send(MESSAGE);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("preview recipient off the allowlist is suppressed, never sent", async () => {
    const pool = fakePool();
    const fetchFn = vi.fn<FetchLike>(async () => {
      throw new Error("must not be called");
    });
    const transport = new BrevoEmailTransport(
      { ...brevoConfig, appEnv: "preview", allowlist: ["@campus.example"] },
      pool,
      fetchFn,
    );
    await transport.send(MESSAGE);
    expect(fetchFn).not.toHaveBeenCalled();
    expect(pool.queries[0].params?.[5]).toBe("suppressed");
    expect(pool.queries[0].params?.[8]).toBe("preview_allowlist");
  });

  it("provider failure marks the row failed with a sanitized code and throws", async () => {
    const pool = fakePool();
    const fetchFn = vi.fn<FetchLike>(async () => ({
      ok: false,
      status: 401,
      json: async () => ({ message: "key synthetic-key rejected" }),
    }));
    const transport = new BrevoEmailTransport(brevoConfig, pool, fetchFn);
    await expect(transport.send(MESSAGE)).rejects.toThrow(/brevo_http_401/);
    const failed = pool.queries.find((q) => q.text.includes("status = 'failed'"));
    expect(failed?.params?.[1]).toBe("brevo_http_401");
    expect(JSON.stringify(pool.queries)).not.toContain("synthetic-key");
  });

  it("dedupe key is stable per kind+recipient+token and hides the token", () => {
    expect(dedupeKeyFor(MESSAGE)).toBe(dedupeKeyFor({ ...MESSAGE }));
    expect(dedupeKeyFor(MESSAGE)).not.toBe(
      dedupeKeyFor({ ...MESSAGE, token: "other-token" }),
    );
    expect(dedupeKeyFor(MESSAGE)).not.toContain(MESSAGE.token);
  });

  it("brevo selection without the outbox pool fails closed", async () => {
    const transport = selectEmailTransport({
      AUTH_EMAIL_TRANSPORT: "brevo",
      BREVO_API_KEY: "synthetic",
      AUTH_EMAIL_FROM: "no-reply@example.test",
      AUTH_EMAIL_FROM_NAME: "Campus Duty",
      APP_ENV: "production",
    });
    await expect(transport.send(MESSAGE)).rejects.toThrow(/not configured/);
  });
});

describe("capture outbox dedupe_key", () => {
  it("populates dedupe_key and dedupes on conflict", async () => {
    const queries: { text: string; params?: unknown[] }[] = [];
    const pool = {
      query: async (text: string, params?: unknown[]) => {
        queries.push({ text, params });
        return { rows: [] };
      },
    };
    await new PgEmailOutbox(pool).send(MESSAGE);
    expect(queries).toHaveLength(1);
    expect(queries[0].text).toContain("dedupe_key");
    expect(queries[0].text).toContain("ON CONFLICT (dedupe_key) DO NOTHING");
    expect(queries[0].params?.[5]).toBe(dedupeKeyFor(MESSAGE));
  });

  it("falls back to pre-0006 columns only on undefined_column", async () => {
    const queries: { text: string; params?: unknown[] }[] = [];
    const pool = {
      query: async (text: string, params?: unknown[]) => {
        queries.push({ text, params });
        if (queries.length === 1) {
          throw Object.assign(new Error("column dedupe_key does not exist"), {
            code: "42703",
          });
        }
        return { rows: [] };
      },
    };
    await new PgEmailOutbox(pool).send(MESSAGE);
    expect(queries).toHaveLength(2);
    expect(queries[1].text).not.toContain("dedupe_key");
    expect(queries[1].params).toHaveLength(5);

    const failing = {
      query: async () => {
        throw Object.assign(new Error("permission denied"), { code: "42501" });
      },
    };
    await expect(new PgEmailOutbox(failing).send(MESSAGE)).rejects.toThrow(
      /permission denied/,
    );
  });
});

describe("readiness health", () => {
  const complete = {
    DATABASE_URL: "postgres://synthetic",
    AUTH_DATABASE_URL: "postgres://synthetic-auth",
    BETTER_AUTH_SECRET: "synthetic",
    APP_ORIGIN: ORIGIN,
    BETTER_AUTH_URL: ORIGIN,
    APP_ENV: "production",
    AUTH_EMAIL_TRANSPORT: "brevo",
    BREVO_API_KEY: "synthetic",
    AUTH_EMAIL_FROM: "no-reply@example.test",
    AUTH_EMAIL_FROM_NAME: "Campus Duty",
  };

  it("origin mismatch fails readiness with names only", async () => {
    const report = await evaluateHealth(
      { ...complete, BETTER_AUTH_URL: "https://other.example" },
      async () => [],
    );
    expect(report.ready).toBe(false);
    expect(report.missing).toContain("APP_ORIGIN!=BETTER_AUTH_URL");
    expect(JSON.stringify(report)).not.toContain("synthetic");
  });

  it("missing email config and missing DB objects fail readiness", async () => {
    const noEmail = await evaluateHealth(
      { ...complete, BREVO_API_KEY: undefined },
      async () => [],
    );
    expect(noEmail.ready).toBe(false);
    expect(noEmail.missing).toContain("BREVO_API_KEY");

    const noTables = await evaluateHealth(complete, async () => [
      "db:auth.rate_limit",
      "db:cd_private.provision_user",
    ]);
    expect(noTables.ready).toBe(false);
    expect(noTables.missing).toEqual([
      "db:auth.rate_limit",
      "db:cd_private.provision_user",
    ]);
  });

  it("DATABASE_URL fallback satisfies auth env when AUTH_DATABASE_URL absent", async () => {
    const { AUTH_DATABASE_URL: _authDatabaseUrl, ...withoutAuthDb } = complete;
    const report = await evaluateHealth(withoutAuthDb, async () => []);
    expect(report.ready).toBe(true);
    expect(report.missing).toEqual([]);
    expect(report.configured.betterAuth).toBe(true);
  });

  it("complete env + present objects is ready", async () => {
    const report = await evaluateHealth(complete, async () => []);
    expect(report.ready).toBe(true);
    expect(report.missing).toEqual([]);
    expect(report.configured.emailTransport).toBe(true);
  });
});

describe("bootstrap state (no student fallback)", () => {
  const user = { id: "u1", email: "person@example.test", name: "Person" };

  it("role-less identity is role_pending with every permission false", () => {
    const payload = buildBootstrap({ user, profile: null, roles: [] });
    expect(payload.state).toBe("role_pending");
    expect(payload.role).toBeNull();
    expect(payload.roles).toEqual([]);
    expect(payload.permissions).toEqual({
      student: false,
      cr: false,
      admin: false,
      superAdmin: false,
    });
  });

  it("highest known role wins, hierarchy permissions, unknown roles dropped", () => {
    const payload = buildBootstrap({
      user,
      profile: { id: "p1" },
      roles: ["student", "admin", "bogus"],
    });
    expect(payload.state).toBe("ok");
    expect(payload.role).toBe("admin");
    expect(payload.roles).toEqual(["admin", "student"]);
    expect(payload.permissions).toEqual({
      student: true,
      cr: true,
      admin: true,
      superAdmin: false,
    });
    expect(permissionsForRoles(["super_admin"]).superAdmin).toBe(true);
    expect(permissionsForRoles(["bogus"]).student).toBe(false);
  });

  it("endpoint rejects non-GET and unauthenticated GET", async () => {
    const post = mockRes();
    await bootstrap({ method: "POST", headers: {} }, post.res);
    expect(post.state.status).toBe(405);
    const get = mockRes();
    await bootstrap({ method: "GET", headers: {} }, get.res);
    expect(get.state.status).toBe(401);
  });
});
