// @vitest-environment node
// Stage 1.8 Better Auth synthetic tests. Everything here is fictional:
// in-memory adapter, capture email outbox, example.test addresses.
// No database, no external email, no real credentials.
import bcrypt from "bcryptjs";
import { memoryAdapter } from "better-auth/adapters/memory";
import { describe, expect, it } from "vitest";
import { decideAccess } from "../../api/_lib/access";
import { resolveAuthDatabaseUrl } from "../../api/_lib/auth-database-url";
import {
  authMode,
  hasSessionCookie,
  identityOrigin,
  legacyJwtEnabled,
  requireUser,
} from "../../api/_lib/auth";
import {
  AUTH_RATE_LIMITS,
  createCampusAuth,
  isTrustedOrigin,
  missingAuthEnv,
  trustedOriginsFor,
  upgradeLegacyPassword,
} from "../../api/_lib/better-auth";
import type { AccessChecker } from "../../api/_lib/better-auth";
import {
  InMemoryEmailOutbox,
  PgEmailOutbox,
  selectEmailTransport,
} from "../../api/_lib/email-transport";
import {
  applyIdentityImport,
  planIdentityImport,
  syntheticIdentityFixture,
} from "../../api/_lib/identity-import";
import type {
  BetterAuthAccountRow,
  BetterAuthUserRow,
} from "../../api/_lib/identity-import";
import {
  hashNewPassword,
  isLegacyBcryptHash,
  needsPasswordUpgrade,
  verifyAndClassify,
  verifyPassword,
} from "../../api/_lib/passwords";
import { createAuthHandler } from "../../api/auth/[...all]";

const ORIGIN = "http://localhost:3000";
const SECRET = "synthetic-test-secret-at-least-32-chars-long";
const PASSWORD = "Synthetic-Pass-123";

type MemoryDb = Record<string, Record<string, unknown>[]>;

function makeAuth(checkAccess?: AccessChecker) {
  const db: MemoryDb = {
    user: [],
    session: [],
    account: [],
    verification: [],
    // Memory adapter keys tables by modelName (rate_limit, see
    // AUTH_FIELD_MAP); the pg schema uses the same table name.
    rate_limit: [],
  };
  const outbox = new InMemoryEmailOutbox();
  const auth = createCampusAuth({
    database: memoryAdapter(db),
    secret: SECRET,
    baseURL: ORIGIN,
    appOrigin: ORIGIN,
    emailTransport: outbox,
    checkAccess: checkAccess ?? (async () => ({ ok: true as const })),
    secureCookies: true,
  });
  const handler = createAuthHandler(auth, [ORIGIN]);
  return { db, outbox, auth, handler };
}

function req(
  path: string,
  init: {
    method?: string;
    body?: unknown;
    cookie?: string;
    origin?: string | null;
  } = {},
): Request {
  const headers = new Headers({
    "x-forwarded-for": "203.0.113.10",
    "user-agent": "vitest-synthetic",
  });
  if (init.origin !== null) headers.set("origin", init.origin ?? ORIGIN);
  if (init.cookie) headers.set("cookie", init.cookie);
  if (init.body !== undefined) headers.set("content-type", "application/json");
  return new Request(`${ORIGIN}${path}`, {
    method: init.method ?? (init.body !== undefined ? "POST" : "GET"),
    headers,
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
}

function cookiePair(response: Response): string {
  return response.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");
}

async function signUpVerified(
  ctx: ReturnType<typeof makeAuth>,
  email: string,
): Promise<string> {
  const signUp = await ctx.handler(
    req("/api/auth/sign-up/email", {
      body: { name: "Synthetic User", email, password: PASSWORD },
    }),
  );
  expect(signUp.status).toBe(200);
  const mail = ctx.outbox.latest("verification", email);
  expect(mail).not.toBeNull();
  const verify = await ctx.handler(req(new URL(mail!.url).pathname + new URL(mail!.url).search));
  expect([200, 302]).toContain(verify.status);
  return cookiePair(verify);
}

describe("passwords: legacy bcrypt + scrypt upgrade marker", () => {
  it("verifies bcrypt, rejects wrong, flags upgrade", async () => {
    const hash = await bcrypt.hash(PASSWORD, 10);
    expect(isLegacyBcryptHash(hash)).toBe(true);
    expect(needsPasswordUpgrade(hash)).toBe(true);
    expect(await verifyPassword({ hash, password: PASSWORD })).toBe(true);
    expect(await verifyPassword({ hash, password: "wrong-password" })).toBe(false);
    expect(await verifyAndClassify({ hash, password: PASSWORD })).toEqual({
      ok: true,
      needsUpgrade: true,
    });
    expect(await verifyAndClassify({ hash, password: "nope-nope" })).toEqual({
      ok: false,
      needsUpgrade: false,
    });
  });

  it("new hashes are scrypt (not bcrypt) and verify", async () => {
    const hash = await hashNewPassword(PASSWORD);
    expect(isLegacyBcryptHash(hash)).toBe(false);
    expect(needsPasswordUpgrade(hash)).toBe(false);
    expect(await verifyPassword({ hash, password: PASSWORD })).toBe(true);
    expect(await verifyPassword({ hash, password: "wrong-password" })).toBe(false);
  });

  it("malformed stored hashes fail closed", async () => {
    expect(await verifyPassword({ hash: "not-a-hash", password: PASSWORD })).toBe(false);
    expect(isLegacyBcryptHash("$2b$10$short")).toBe(false);
  });

  it("upgradeLegacyPassword rewrites only a verified legacy hash", async () => {
    const legacy = await bcrypt.hash(PASSWORD, 10);
    let stored = legacy;
    const update = async (h: string) => {
      stored = h;
    };
    const accounts = [{ providerId: "credential", password: legacy }];
    expect(
      await upgradeLegacyPassword({ accounts, password: "wrong-password", updatePassword: update }),
    ).toBe(false);
    expect(stored).toBe(legacy);
    expect(
      await upgradeLegacyPassword({ accounts, password: PASSWORD, updatePassword: update }),
    ).toBe(true);
    expect(isLegacyBcryptHash(stored)).toBe(false);
    expect(await verifyPassword({ hash: stored, password: PASSWORD })).toBe(true);
    // Second run: already scrypt, no rewrite.
    expect(
      await upgradeLegacyPassword({
        accounts: [{ providerId: "credential", password: stored }],
        password: PASSWORD,
        updatePassword: update,
      }),
    ).toBe(false);
  });
});

describe("identity import: UUID preserve, 21 users / 19 profiles (G16)", () => {
  it("plans G16 counts: 15 holders, 6 role-less default-deny, 0 provisioning", async () => {
    const hash = await bcrypt.hash(PASSWORD, 10);
    const fixture = syntheticIdentityFixture(hash);
    const plan = planIdentityImport(fixture, () => "acct-id");
    expect(plan.errors).toEqual([]);
    expect(plan.counts).toEqual({
      users: 21,
      profiles: 19,
      profileLess: 2,
      credentialAccounts: 21,
      roleRows: 20,
      distinctRoleHolders: 15,
      usersWithoutRole: 6,
      multipleRoleAccounts: 4,
      elevatedDistinct: 4,
      adminSuperDistinct: 2,
      profileLessRoleLess: 2,
      profileLessOnly: 0,
      roleLessOnly: 4,
      completeProfileAndRole: 15,
      needsProvisioning: 0,
      pendingRoleDecision: 6,
    });
    // UUIDs and hashes preserved verbatim, credential account per user.
    expect(plan.users.map((u) => u.id)).toEqual(fixture.map((u) => u.id));
    expect(plan.accounts.every((a) => a.providerId === "credential")).toBe(true);
    expect(plan.accounts.every((a) => a.accountId === a.userId)).toBe(true);
    expect(plan.accounts.every((a) => a.password === hash)).toBe(true);
    expect(plan.users.every((u) => u.emailVerified)).toBe(true);
    // Default deny: both profile-less users are role-less, so neither
    // is provisioned and no student role is auto-assigned; all 6
    // role-less identities wait for an owner decision.
    expect(plan.needsProvisioning).toEqual([]);
    expect(plan.pendingVerification).toEqual([]);
    expect(plan.pendingRoleDecision).toEqual(
      fixture.slice(15).map((u) => u.id),
    );
  });

  it("profile-less with a role + verified is provisioning-eligible; unverified is not", async () => {
    const hash = await bcrypt.hash(PASSWORD, 10);
    const base = syntheticIdentityFixture(hash)[0];
    const eligible = planIdentityImport([
      { ...base, profileId: null, roles: ["student"] },
    ]);
    expect(eligible.needsProvisioning).toEqual([base.id]);
    expect(eligible.pendingRoleDecision).toEqual([]);
    const unverified = planIdentityImport([
      { ...base, profileId: null, roles: ["student"], emailVerified: false },
    ]);
    expect(unverified.needsProvisioning).toEqual([]);
    expect(unverified.pendingVerification).toEqual([base.id]);
    const unknown = planIdentityImport([{ ...base, roles: ["owner"] }]);
    expect(unknown.errors.length).toBeGreaterThan(0);
    const dup = planIdentityImport([
      { ...base, roles: ["student", "student"] },
    ]);
    expect(dup.errors.length).toBeGreaterThan(0);
  });

  it("apply is idempotent and refuses a plan with errors", async () => {
    const hash = await bcrypt.hash(PASSWORD, 10);
    const plan = planIdentityImport(syntheticIdentityFixture(hash));
    const users = new Map<string, BetterAuthUserRow>();
    const accounts = new Map<string, BetterAuthAccountRow>();
    const executor = {
      insertUserIfAbsent: async (u: BetterAuthUserRow) => {
        if (users.has(u.id)) return false;
        users.set(u.id, u);
        return true;
      },
      insertAccountIfAbsent: async (a: BetterAuthAccountRow) => {
        const key = `${a.providerId}:${a.accountId}`;
        if (accounts.has(key)) return false;
        accounts.set(key, a);
        return true;
      },
    };
    const first = await applyIdentityImport(executor, plan);
    expect(first.usersInserted).toBe(21);
    expect(first.accountsInserted).toBe(21);
    expect(first.needsProvisioning).toHaveLength(0);
    expect(first.pendingRoleDecision).toHaveLength(6);
    const second = await applyIdentityImport(executor, plan);
    expect(second.usersInserted).toBe(0);
    expect(second.accountsInserted).toBe(0);
    expect(second.usersKept).toBe(21);

    const bad = planIdentityImport([
      { ...syntheticIdentityFixture(hash)[0], passwordHash: "plain" },
      { ...syntheticIdentityFixture(hash)[1], email: "SYNTHETIC-USER-1@example.test" },
    ]);
    expect(bad.errors.length).toBeGreaterThan(0);
    await expect(applyIdentityImport(executor, bad)).rejects.toThrow(/refusing/);
  });
});

describe("handler config: origins, cookies, rate limits", () => {
  it("config is locked down as documented", () => {
    const { auth } = makeAuth();
    expect(auth.options.trustedOrigins).toEqual([ORIGIN]);
    expect(auth.options.advanced?.useSecureCookies).toBe(true);
    expect(auth.options.advanced?.disableCSRFCheck).toBe(false);
    expect(auth.options.advanced?.disableOriginCheck).toBe(false);
    expect(auth.options.session?.cookieCache?.enabled).toBe(false);
    expect(auth.options.emailAndPassword?.requireEmailVerification).toBe(true);
    expect(auth.options.emailAndPassword?.revokeSessionsOnPasswordReset).toBe(true);
    expect(auth.options.rateLimit?.enabled).toBe(true);
    expect(auth.options.rateLimit?.customRules).toEqual(AUTH_RATE_LIMITS.customRules);
    expect(trustedOriginsFor({ baseURL: "https://app.example", appOrigin: ORIGIN })).toEqual([
      ORIGIN,
      "https://app.example",
    ]);
    expect(isTrustedOrigin("https://evil.example", [ORIGIN])).toBe(false);
    expect(isTrustedOrigin(null, [ORIGIN])).toBe(false);
    expect(missingAuthEnv({})).toEqual([
      "AUTH_DATABASE_URL",
      "BETTER_AUTH_SECRET",
      "APP_ORIGIN",
      "BETTER_AUTH_URL",
    ]);
    expect(
      missingAuthEnv({
        AUTH_DATABASE_URL: "postgres://x",
        BETTER_AUTH_SECRET: "s",
        APP_ORIGIN: ORIGIN,
        BETTER_AUTH_URL: ORIGIN,
      }),
    ).toEqual([]);
    // DATABASE_URL is the fallback when AUTH_DATABASE_URL is absent.
    expect(
      missingAuthEnv({
        DATABASE_URL: "postgres://runtime@example.test/db",
        BETTER_AUTH_SECRET: SECRET,
        APP_ORIGIN: ORIGIN,
        BETTER_AUTH_URL: ORIGIN,
      }),
    ).toEqual([]);
    expect(
      resolveAuthDatabaseUrl({
        AUTH_DATABASE_URL: "postgres://auth@example.test/db",
        DATABASE_URL: "postgres://app@example.test/db",
      }),
    ).toBe("postgres://auth@example.test/db");
    expect(
      resolveAuthDatabaseUrl({
        AUTH_DATABASE_URL: "  ",
        DATABASE_URL: "postgres://app@example.test/db",
      }),
    ).toBe("postgres://app@example.test/db");
  });

  it("rejects mutating requests from an untrusted origin", async () => {
    const { handler } = makeAuth();
    const res = await handler(
      req("/api/auth/sign-in/email", {
        body: { email: "a@example.test", password: PASSWORD },
        origin: "https://evil.example",
      }),
    );
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "origin_not_allowed" });
    expect(res.headers.get("cache-control")).toContain("no-store");
  });
});

describe("signup / verification / login / logout (in-memory)", () => {
  it("full flow with capture outbox and secure cookie", async () => {
    const ctx = makeAuth();
    const email = "new-user@example.test";

    const signUp = await ctx.handler(
      req("/api/auth/sign-up/email", {
        body: { name: "Synthetic User", email, password: PASSWORD },
      }),
    );
    expect(signUp.status).toBe(200);
    // Verification required: no session yet, capture mail written.
    expect(ctx.db.session).toHaveLength(0);
    const mail = ctx.outbox.latest("verification", email);
    expect(mail?.token).toBeTruthy();
    expect(ctx.db.user).toHaveLength(1);
    expect(ctx.db.account).toHaveLength(1);
    const storedHash = String(
      ctx.db.account[0].password ?? ctx.db.account[0].password_hash ?? "",
    );
    expect(isLegacyBcryptHash(storedHash)).toBe(false);

    // Login before verification is refused, no session minted.
    const early = await ctx.handler(
      req("/api/auth/sign-in/email", { body: { email, password: PASSWORD } }),
    );
    expect(early.status).not.toBe(200);
    expect(ctx.db.session).toHaveLength(0);

    // Verify via captured link: session cookie is Secure/HttpOnly/Lax.
    const verifyUrl = new URL(mail!.url);
    const verify = await ctx.handler(req(verifyUrl.pathname + verifyUrl.search));
    expect([200, 302]).toContain(verify.status);
    const setCookie = verify.headers.getSetCookie().join("\n");
    expect(setCookie).toContain("campusduty.session_token=");
    expect(setCookie).toMatch(/HttpOnly/i);
    expect(setCookie).toMatch(/Secure/i);
    expect(setCookie).toMatch(/SameSite=Lax/i);
    const cookie = cookiePair(verify);
    expect(hasSessionCookie({ headers: { cookie } })).toBe(true);

    const session = await ctx.handler(req("/api/auth/get-session", { cookie }));
    expect(session.status).toBe(200);
    const sessionBody = (await session.json()) as { user: { email: string } };
    expect(sessionBody.user.email).toBe(email);

    // Wrong password rejected; right password logs in again.
    const wrong = await ctx.handler(
      req("/api/auth/sign-in/email", { body: { email, password: "wrong-password" } }),
    );
    expect(wrong.status).toBe(401);

    // Logout invalidates the DB session: old cookie no longer works.
    const logout = await ctx.handler(
      req("/api/auth/sign-out", { body: {}, cookie }),
    );
    expect(logout.status).toBe(200);
    const after = await ctx.handler(req("/api/auth/get-session", { cookie }));
    const afterBody = (await after.json().catch(() => null)) as
      | { user?: unknown }
      | null;
    expect(afterBody?.user).toBeFalsy();
  });

  it("reset password via capture token revokes sessions", async () => {
    const ctx = makeAuth();
    const email = "reset-user@example.test";
    const cookie = await signUpVerified(ctx, email);
    expect(cookie).toContain("campusduty.session_token=");

    const request = await ctx.handler(
      req("/api/auth/request-password-reset", {
        body: { email, redirectTo: "/reset-password" },
      }),
    );
    expect(request.status).toBe(200);
    const mail = ctx.outbox.latest("reset-password", email);
    expect(mail?.token).toBeTruthy();

    const reset = await ctx.handler(
      req("/api/auth/reset-password", {
        body: { newPassword: "New-Synthetic-Pass-456", token: mail!.token },
      }),
    );
    expect(reset.status).toBe(200);

    // Old session revoked, old password dead, new password works.
    const stale = await ctx.handler(req("/api/auth/get-session", { cookie }));
    const staleBody = (await stale.json().catch(() => null)) as
      | { user?: unknown }
      | null;
    expect(staleBody?.user).toBeFalsy();
    const oldLogin = await ctx.handler(
      req("/api/auth/sign-in/email", { body: { email, password: PASSWORD } }),
    );
    expect(oldLogin.status).toBe(401);
    const newLogin = await ctx.handler(
      req("/api/auth/sign-in/email", {
        body: { email, password: "New-Synthetic-Pass-456" },
      }),
    );
    expect(newLogin.status).toBe(200);

    // Anti-enumeration: unknown email gets the same generic success.
    const unknown = await ctx.handler(
      req("/api/auth/request-password-reset", {
        body: { email: "nobody@example.test", redirectTo: "/reset-password" },
      }),
    );
    expect(unknown.status).toBe(200);
    expect(ctx.outbox.latest("reset-password", "nobody@example.test")).toBeNull();
  });
});

describe("legacy bcrypt login upgrades to scrypt", () => {
  it("imported UUID user logs in, hash upgraded, wrong password kept out", async () => {
    const ctx = makeAuth();
    const legacyId = "00000000-0000-4000-8000-000000000021";
    const legacyHash = await bcrypt.hash(PASSWORD, 10);
    const internal = (await ctx.auth.$context).internalAdapter;
    const user = await internal.createUser(
      {
        id: legacyId,
        name: "Synthetic Legacy",
        email: "legacy@example.test",
        emailVerified: true,
      },
      { method: "admin" },
    );
    expect(user.id).toBe(legacyId);
    await internal.createAccount({
      userId: legacyId,
      accountId: legacyId,
      providerId: "credential",
      password: legacyHash,
    });

    const wrong = await ctx.handler(
      req("/api/auth/sign-in/email", {
        body: { email: "legacy@example.test", password: "wrong-password" },
      }),
    );
    expect(wrong.status).toBe(401);
    let accounts = await internal.findAccounts(legacyId);
    expect(accounts[0].password).toBe(legacyHash);

    const login = await ctx.handler(
      req("/api/auth/sign-in/email", {
        body: { email: "legacy@example.test", password: PASSWORD },
      }),
    );
    expect(login.status).toBe(200);
    accounts = await internal.findAccounts(legacyId);
    expect(isLegacyBcryptHash(accounts[0].password ?? "")).toBe(false);
    expect(
      await verifyPassword({ hash: accounts[0].password ?? "", password: PASSWORD }),
    ).toBe(true);

    // Second login goes through the scrypt path.
    const again = await ctx.handler(
      req("/api/auth/sign-in/email", {
        body: { email: "legacy@example.test", password: PASSWORD },
      }),
    );
    expect(again.status).toBe(200);
  });
});

describe("blocked / maintenance gate at session creation", () => {
  it("blocked user gets 403 and no session; maintenance gets 503", async () => {
    const blocked = makeAuth(async () =>
      decideAccess({ profileBlocked: false, activeBlock: true, maintenanceMode: false }),
    );
    // Seed directly: signup would also try to mint a session on verify.
    const internal = (await blocked.auth.$context).internalAdapter;
    const id = "00000000-0000-4000-8000-000000000099";
    await internal.createUser(
      { id, name: "Blocked Synthetic", email: "blocked@example.test", emailVerified: true },
      { method: "admin" },
    );
    await internal.createAccount({
      userId: id,
      accountId: id,
      providerId: "credential",
      password: await hashNewPassword(PASSWORD),
    });
    const res = await blocked.handler(
      req("/api/auth/sign-in/email", {
        body: { email: "blocked@example.test", password: PASSWORD },
      }),
    );
    expect(res.status).toBe(403);
    expect(blocked.db.session).toHaveLength(0);

    const maintenance = makeAuth(async () =>
      decideAccess({ profileBlocked: false, activeBlock: false, maintenanceMode: true }),
    );
    const mInternal = (await maintenance.auth.$context).internalAdapter;
    await mInternal.createUser(
      { id, name: "Maint Synthetic", email: "maint@example.test", emailVerified: true },
      { method: "admin" },
    );
    await mInternal.createAccount({
      userId: id,
      accountId: id,
      providerId: "credential",
      password: await hashNewPassword(PASSWORD),
    });
    const mRes = await maintenance.handler(
      req("/api/auth/sign-in/email", {
        body: { email: "maint@example.test", password: PASSWORD },
      }),
    );
    expect(mRes.status).toBe(503);
    expect(maintenance.db.session).toHaveLength(0);
  });
});

describe("rate limiting", () => {
  it("password-reset requests are limited per window", async () => {
    const ctx = makeAuth();
    const limit = AUTH_RATE_LIMITS.customRules["/request-password-reset"].max;
    let last: Response | null = null;
    for (let i = 0; i < limit + 1; i++) {
      last = await ctx.handler(
        req("/api/auth/request-password-reset", {
          body: { email: "someone@example.test", redirectTo: "/reset-password" },
        }),
      );
      if (i < limit) expect(last.status).toBe(200);
    }
    expect(last?.status).toBe(429);
  });
});

describe("requireUser: Better Auth session + legacy flag", () => {
  const cookieReq = {
    headers: { cookie: "campusduty.session_token=synthetic-token" },
  };

  it("cookie session resolves the user", async () => {
    const result = await requireUser(cookieReq, {
      env: { AUTH_MODE: "better-auth" },
      getSession: async () => ({
        user: { id: "00000000-0000-4000-8000-000000000001", email: "a@example.test" },
      }),
    });
    expect(result).toEqual({
      ok: true,
      user: {
        id: "00000000-0000-4000-8000-000000000001",
        email: "a@example.test",
        name: null,
        origin: "imported-or-unknown",
      },
    });
  });

  it("better-auth mode never falls back to legacy JWT", async () => {
    let legacyCalled = false;
    const result = await requireUser(
      { headers: { authorization: "Bearer synthetic" } },
      {
        env: { AUTH_MODE: "better-auth" },
        getSession: async () => null,
        legacy: async () => {
          legacyCalled = true;
          return { ok: true as const, user: { id: "x", email: null, name: null, origin: "imported-or-unknown" as const } };
        },
      },
    );
    expect(result.ok).toBe(false);
    expect(legacyCalled).toBe(false);
    expect(authMode({ AUTH_MODE: "better-auth" })).toBe("better-auth");
    expect(legacyJwtEnabled({ AUTH_MODE: "better-auth" })).toBe(false);
    expect(legacyJwtEnabled({ AUTH_MODE: "dual", AUTH_LEGACY_JWT_ENABLED: "false" })).toBe(false);
    expect(legacyJwtEnabled({ AUTH_MODE: "dual" })).toBe(true);
    expect(legacyJwtEnabled({ AUTH_MODE: "legacy" })).toBe(true);
  });

  it("unset/garbage AUTH_MODE defaults to better-auth, never Supabase fallback", async () => {
    expect(authMode({})).toBe("better-auth");
    expect(authMode({ AUTH_MODE: "" })).toBe("better-auth");
    expect(authMode({ AUTH_MODE: "supabase" })).toBe("better-auth");
    expect(legacyJwtEnabled({})).toBe(false);
    for (const env of [{}, { AUTH_MODE: "garbage" }]) {
      let legacyCalled = false;
      const result = await requireUser(
        { headers: { authorization: "Bearer synthetic-token" } },
        {
          env,
          getSession: async () => null,
          legacy: async () => {
            legacyCalled = true;
            return {
              ok: true as const,
              user: {
                id: "x",
                email: null,
                name: null,
                origin: "imported-or-unknown" as const,
              },
            };
          },
        },
      );
      expect(result).toEqual({ ok: false, status: 401, error: "unauthorized" });
      expect(legacyCalled).toBe(false);
    }
  });

  it("identityOrigin: only post-cutover creation is a new signup", () => {
    const env = { IDENTITY_IMPORT_CUTOVER_AT: "2026-12-20T00:00:00.000Z" };
    expect(identityOrigin("2026-12-20T00:00:01.000Z", env)).toBe("new-signup");
    expect(identityOrigin("2026-12-19T23:59:59.000Z", env)).toBe("imported-or-unknown");
    expect(identityOrigin("2026-12-20T00:00:00.000Z", env)).toBe("imported-or-unknown");
    expect(identityOrigin(new Date("2027-01-01T00:00:00.000Z"), {})).toBe("imported-or-unknown");
    expect(identityOrigin(null, env)).toBe("imported-or-unknown");
    expect(identityOrigin("not-a-date", env)).toBe("imported-or-unknown");
    expect(
      identityOrigin("2027-01-01T00:00:00.000Z", {
        IDENTITY_IMPORT_CUTOVER_AT: "garbage",
      }),
    ).toBe("imported-or-unknown");
  });

  it("explicit dual mode falls back to legacy only without a valid session", async () => {
    const result = await requireUser(
      { headers: { authorization: "Bearer synthetic" } },
      {
        env: { AUTH_MODE: "dual" },
        getSession: async () => null,
        legacy: async () => ({
          ok: true as const,
          user: { id: "legacy-id", email: "l@example.test", name: null, origin: "imported-or-unknown" as const },
        }),
      },
    );
    expect(result.ok).toBe(true);
  });
});

describe("email transport selection (capture only, no external send)", () => {
  it("production without provider fails closed; capture writes outbox rows", async () => {
    const prod = selectEmailTransport({ APP_ENV: "production" });
    await expect(
      prod.send({
        kind: "verification",
        to: "a@example.test",
        url: "http://localhost/verify",
        token: "t",
        userId: "u",
      }),
    ).rejects.toThrow(/not configured/);

    const queries: { text: string; params?: unknown[] }[] = [];
    const pool = {
      query: async (text: string, params?: unknown[]) => {
        queries.push({ text, params });
        return { rowCount: 1 };
      },
    };
    const capture = selectEmailTransport(
      { APP_ENV: "preview", AUTH_EMAIL_TRANSPORT: "capture" },
      pool,
    );
    expect(capture).toBeInstanceOf(PgEmailOutbox);
    await capture.send({
      kind: "reset-password",
      to: "a@example.test",
      url: "http://localhost/reset?token=t",
      token: "t",
      userId: "00000000-0000-4000-8000-000000000001",
    });
    expect(queries).toHaveLength(1);
    expect(queries[0].text).toContain("auth.email_outbox");
    expect(queries[0].params?.[0]).toBe("reset-password");
  });
});
