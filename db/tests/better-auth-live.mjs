// Stage 1.9 Better Auth + cd_auth live integration test against a
// LOCAL scratch PostgreSQL (socket only). Synthetic data only
// (@example.test), no external email (capture outbox table), no real
// credentials: cd_auth/cd_runtime passwords are generated in memory,
// set on the scratch cluster, and never printed or committed.
//
// Prereqs: a throwaway database on an isolated cluster, e.g.
//   /usr/lib/postgresql/16/bin/initdb -D /tmp/cd-pg/data -U postgres
//   pg_ctl -o "-k /tmp/cd-pg-sock -p 55419 -c listen_addresses=''" start
//   createdb -h /tmp/cd-pg-sock -p 55419 -U postgres cd_live19
//   CD_LIVE_PGHOST=/tmp/cd-pg-sock CD_LIVE_PGPORT=55419 \
//   CD_LIVE_PGUSER=postgres CD_LIVE_PGDATABASE=cd_live19 \
//     node db/tests/better-auth-live.mjs
// The script applies db/migrations/0002_canonical.sql then
// 0003_better_auth.sql as the owner (both idempotent), compiles the
// TypeScript API modules to a temp build dir (removed after), and
// exercises the real getCampusAuth() env wiring: AUTH_DATABASE_URL
// is the cd_auth login, DATABASE_URL is cd_runtime. AUTH_MODE is
// deliberately left unset to prove the better-auth default.
// Exits 2 with NOT VERIFIED when the scratch cluster is unavailable.
import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import bcrypt from "bcryptjs";
import pg from "pg";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const ORIGIN = "http://localhost:3000";
const PASSWORD = "Synthetic-Pass-123";
const NEW_PASSWORD = "New-Synthetic-Pass-456";

let pass = 0;
let fail = 0;
function check(name, cond, detail = "") {
  console.log(`${cond ? "PASS" : "FAIL"} ${name}${cond ? "" : ` :: ${detail}`}`);
  if (cond) pass++;
  else fail++;
}

const socketDir = process.env.CD_LIVE_PGHOST;
const port = process.env.CD_LIVE_PGPORT;
const ownerUser = process.env.CD_LIVE_PGUSER || "postgres";
const database = process.env.CD_LIVE_PGDATABASE || "cd_live19";
if (!socketDir || !port) {
  console.log("NOT VERIFIED: set CD_LIVE_PGHOST (socket dir) and CD_LIVE_PGPORT for a scratch cluster");
  process.exit(2);
}

function connString(user, password) {
  const auth = password ? `${user}:${password}` : user;
  return `postgresql://${auth}@/${database}?host=${encodeURIComponent(socketDir)}&port=${port}`;
}
function poolFor(user, password) {
  return new pg.Pool({
    host: socketDir,
    port: Number(port),
    user,
    password,
    database,
    max: 4,
  });
}

const owner = poolFor(ownerUser);
try {
  await owner.query("SELECT 1");
} catch (error) {
  console.log(`NOT VERIFIED: cannot connect to scratch cluster (${error.code || error.message})`);
  process.exit(2);
}

const buildDir = path.join(repoRoot, "db/tests/.live-build");
let authPool;
let runtimePool;
try {
  // Apply canonical + Better Auth migrations as owner, in order.
  for (const file of ["0002_canonical.sql", "0003_better_auth.sql"]) {
    const sql = readFileSync(path.join(repoRoot, "db/migrations", file), "utf8");
    await owner.query(sql);
  }
  check("migrations 0002+0003 apply", true);

  // Synthetic login passwords, memory only (hex: safe SQL literal).
  const authPassword = randomBytes(24).toString("hex");
  const runtimePassword = randomBytes(24).toString("hex");
  await owner.query(`ALTER ROLE cd_auth PASSWORD '${authPassword}'`);
  await owner.query(`ALTER ROLE cd_runtime PASSWORD '${runtimePassword}'`);
  authPool = poolFor("cd_auth", authPassword);
  runtimePool = poolFor("cd_runtime", runtimePassword);
  const whoAuth = await authPool.query("SELECT current_user AS u");
  const whoRuntime = await runtimePool.query("SELECT current_user AS u");
  check(
    "cd_auth and cd_runtime log in with synthetic passwords",
    whoAuth.rows[0].u === "cd_auth" && whoRuntime.rows[0].u === "cd_runtime",
  );

  // Compile the real TS modules (factory, handler, import, auth).
  rmSync(buildDir, { recursive: true, force: true });
  execFileSync(
    process.execPath,
    [
      path.join(repoRoot, "node_modules/typescript/bin/tsc"),
      "api/_lib/better-auth.ts",
      "api/_lib/identity-import.ts",
      "api/_lib/auth.ts",
      "api/auth/[...all].ts",
      "--outDir", buildDir,
      "--rootDir", "api",
      "--module", "nodenext",
      "--moduleResolution", "nodenext",
      "--target", "es2022",
      "--skipLibCheck",
      "--types", "node",
    ],
    { cwd: repoRoot, stdio: "pipe" },
  );
  const betterAuth = await import(path.join(buildDir, "_lib/better-auth.js"));
  const identityImport = await import(path.join(buildDir, "_lib/identity-import.js"));
  const authLib = await import(path.join(buildDir, "_lib/auth.js"));
  const handlerLib = await import(path.join(buildDir, "auth/[...all].js"));
  const passwords = await import(path.join(buildDir, "_lib/passwords.js"));

  // Real env wiring. AUTH_MODE unset on purpose (default proof).
  const env = {
    AUTH_DATABASE_URL: connString("cd_auth", authPassword),
    DATABASE_URL: connString("cd_runtime", runtimePassword),
    BETTER_AUTH_SECRET: "synthetic-live-secret-at-least-32-chars",
    APP_ORIGIN: ORIGIN,
    APP_ENV: "test",
    AUTH_EMAIL_TRANSPORT: "capture",
    IDENTITY_IMPORT_CUTOVER_AT: "2026-01-01T00:00:00.000Z",
  };
  betterAuth.resetCampusAuthCache();
  const auth = betterAuth.getCampusAuth(env);
  const handler = handlerLib.createAuthHandler(auth, [ORIGIN]);

  let ipCounter = 10;
  function req(pathname, init = {}) {
    const headers = new Headers({
      "x-forwarded-for": `203.0.113.${ipCounter}`,
      "user-agent": "better-auth-live-synthetic",
      origin: ORIGIN,
    });
    if (init.cookie) headers.set("cookie", init.cookie);
    if (init.body !== undefined) headers.set("content-type", "application/json");
    return new Request(`${ORIGIN}${pathname}`, {
      method: init.method ?? (init.body !== undefined ? "POST" : "GET"),
      headers,
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    });
  }
  function cookiePair(response) {
    return response.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  }
  async function capturedMail(kind, email) {
    const r = await authPool.query(
      `SELECT url, token FROM auth.email_outbox
       WHERE kind = $1 AND to_email = $2 ORDER BY created_at DESC, id DESC LIMIT 1`,
      [kind, email],
    );
    return r.rows[0] ?? null;
  }
  async function sessionCount(userId) {
    const r = await authPool.query(
      "SELECT count(*)::int AS n FROM auth.session WHERE user_id = $1",
      [userId],
    );
    return r.rows[0].n;
  }
  async function signIn(email, password) {
    ipCounter++;
    return handler(req("/api/auth/sign-in/email", { body: { email, password } }));
  }

  // --- AUTH_MODE default: no silent Supabase fallback ---
  check("AUTH_MODE unset defaults to better-auth", authLib.authMode({}) === "better-auth");
  check("legacy JWT disabled by default", authLib.legacyJwtEnabled({}) === false);
  let legacyCalled = false;
  const bearerOnly = await authLib.requireUser(
    { headers: { authorization: "Bearer synthetic-token" } },
    {
      env: {},
      getSession: async () => null,
      legacy: async () => {
        legacyCalled = true;
        return { ok: true, user: { id: "x", email: null, name: null, origin: "imported-or-unknown" } };
      },
    },
  );
  check("default mode: bearer-only unauthorized, legacy never called",
    bearerOnly.ok === false && !legacyCalled);

  // --- Signup -> capture verify -> login -> logout (real pg) ---
  const email = `live-${randomUUID().slice(0, 8)}@example.test`;
  ipCounter++;
  const signUp = await handler(req("/api/auth/sign-up/email", {
    body: { name: "Synthetic Live", email, password: PASSWORD },
  }));
  check("signup 200 on pg", signUp.status === 200, `status ${signUp.status}`);
  const mail = await capturedMail("verification", email);
  check("verification captured in auth.email_outbox", Boolean(mail?.token));
  const early = await signIn(email, PASSWORD);
  check("login before verification refused", early.status !== 200, `status ${early.status}`);
  const verifyUrl = new URL(mail.url);
  const verify = await handler(req(verifyUrl.pathname + verifyUrl.search));
  check("verify-email succeeds", [200, 302].includes(verify.status), `status ${verify.status}`);
  const setCookie = verify.headers.getSetCookie().join("\n");
  check("session cookie HttpOnly/SameSite=Lax",
    /HttpOnly/i.test(setCookie) && /SameSite=Lax/i.test(setCookie));
  let cookie = cookiePair(verify);
  const sessionRes = await handler(req("/api/auth/get-session", { cookie }));
  const sessionBody = await sessionRes.json().catch(() => null);
  check("get-session returns the pg user",
    sessionRes.status === 200 && sessionBody?.user?.email === email);
  const newUserId = sessionBody.user.id;
  check("new signup origin marker is new-signup (no cutover env needed)",
    sessionBody.user.origin === "new-signup" &&
    authLib.identityOrigin(sessionBody.user.createdAt, {}, sessionBody.user.origin) === "new-signup",
    JSON.stringify(sessionBody.user));
  const hookCounts = await owner.query(
    `SELECT (SELECT count(*)::int FROM public.profiles WHERE user_id = $1) AS profiles,
            (SELECT count(*)::int FROM public.user_roles WHERE user_id = $1 AND role = 'student') AS student`,
    [newUserId]);
  check("signup hook already created profile + student role",
    hookCounts.rows[0].profiles === 1 && hookCounts.rows[0].student === 1,
    JSON.stringify(hookCounts.rows[0]));

  const wrong = await signIn(email, "wrong-password");
  check("wrong password 401", wrong.status === 401, `status ${wrong.status}`);

  // Session revoke: deleting the DB session kills the cookie.
  await authPool.query("DELETE FROM auth.session WHERE user_id = $1", [newUserId]);
  const revoked = await handler(req("/api/auth/get-session", { cookie }));
  const revokedBody = await revoked.json().catch(() => null);
  check("DB session revoke invalidates cookie", !revokedBody?.user);

  const login = await signIn(email, PASSWORD);
  check("login after verify 200", login.status === 200, `status ${login.status}`);
  cookie = cookiePair(login);
  ipCounter++;
  const logout = await handler(req("/api/auth/sign-out", { body: {}, cookie }));
  check("logout 200", logout.status === 200, `status ${logout.status}`);
  const afterLogout = await handler(req("/api/auth/get-session", { cookie }));
  const afterLogoutBody = await afterLogout.json().catch(() => null);
  check("logout invalidates session", !afterLogoutBody?.user && (await sessionCount(newUserId)) === 0);

  // --- Reset via capture token revokes sessions ---
  const login2 = await signIn(email, PASSWORD);
  cookie = cookiePair(login2);
  ipCounter++;
  const resetReq = await handler(req("/api/auth/request-password-reset", {
    body: { email, redirectTo: "/reset-password" },
  }));
  check("request-password-reset 200", resetReq.status === 200, `status ${resetReq.status}`);
  const resetMail = await capturedMail("reset-password", email);
  check("reset captured in auth.email_outbox", Boolean(resetMail?.token));
  ipCounter++;
  const reset = await handler(req("/api/auth/reset-password", {
    body: { newPassword: NEW_PASSWORD, token: resetMail.token },
  }));
  check("reset-password 200", reset.status === 200, `status ${reset.status}`);
  const stale = await handler(req("/api/auth/get-session", { cookie }));
  const staleBody = await stale.json().catch(() => null);
  check("reset revokes existing sessions", !staleBody?.user);
  const oldLogin = await signIn(email, PASSWORD);
  check("old password dead after reset", oldLogin.status === 401);
  const newLogin = await signIn(email, NEW_PASSWORD);
  check("new password logs in", newLogin.status === 200, `status ${newLogin.status}`);

  // --- Legacy bcrypt import: UUID preserved, scrypt upgrade ---
  const legacyId = randomUUID();
  const legacyEmail = `legacy-${randomUUID().slice(0, 8)}@example.test`;
  const legacyHash = await bcrypt.hash(PASSWORD, 10);
  const plan = identityImport.planIdentityImport([{
    id: legacyId,
    email: legacyEmail,
    emailVerified: true,
    name: "Synthetic Legacy",
    passwordHash: legacyHash,
    createdAt: new Date("2025-06-01T00:00:00.000Z"),
    updatedAt: new Date("2025-06-01T00:00:00.000Z"),
    profileId: null,
    roles: [],
  }]);
  check("import plan: role-less profile-less is pending, not provisioning",
    plan.errors.length === 0 &&
    plan.pendingRoleDecision.length === 1 &&
    plan.needsProvisioning.length === 0);
  const executor = new identityImport.PgIdentityImportExecutor(authPool);
  const applied = await identityImport.applyIdentityImport(executor, plan);
  const reapplied = await identityImport.applyIdentityImport(executor, plan);
  check("pg import idempotent (insert then keep)",
    applied.usersInserted === 1 && applied.accountsInserted === 1 &&
    reapplied.usersInserted === 0 && reapplied.accountsInserted === 0);
  const legacyWrong = await signIn(legacyEmail, "wrong-password");
  check("legacy wrong password 401", legacyWrong.status === 401);
  const legacyLogin = await signIn(legacyEmail, PASSWORD);
  check("legacy bcrypt login 200", legacyLogin.status === 200, `status ${legacyLogin.status}`);
  const legacyCookie = cookiePair(legacyLogin);
  const legacySession = await handler(req("/api/auth/get-session", { cookie: legacyCookie }));
  const legacyBody = await legacySession.json().catch(() => null);
  check("legacy UUID preserved in session", legacyBody?.user?.id === legacyId);
  check("legacy origin marker is imported -> imported-or-unknown",
    legacyBody?.user?.origin === "imported" &&
    authLib.identityOrigin(legacyBody?.user?.createdAt, env, legacyBody?.user?.origin) === "imported-or-unknown",
    JSON.stringify(legacyBody?.user));
  const acct = await authPool.query(
    "SELECT password FROM auth.account WHERE user_id = $1 AND provider_id = 'credential'",
    [legacyId],
  );
  const upgradedHash = acct.rows[0]?.password ?? "";
  check("hash upgraded bcrypt -> scrypt on first login",
    !passwords.isLegacyBcryptHash(upgradedHash) &&
    (await passwords.verifyPassword({ hash: upgradedHash, password: PASSWORD })));
  const legacyAgain = await signIn(legacyEmail, PASSWORD);
  check("second legacy login via scrypt 200", legacyAgain.status === 200);

  // --- provision_user default deny / eligible / new signup ---
  async function provisionAs(userId, grant) {
    const client = await runtimePool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT set_config('app.user_id', $1, true)", [userId]);
      const r = await client.query(
        "SELECT cd_private.provision_user($1, $2, $3) AS pid",
        ["Synthetic Live", grant, null],
      );
      await client.query("COMMIT");
      return { ok: true, pid: r.rows[0].pid };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      return { ok: false, code: error.code, message: error.message };
    } finally {
      client.release();
    }
  }
  async function profileRoleCounts(userId) {
    const r = await owner.query(
      `SELECT (SELECT count(*)::int FROM public.profiles WHERE user_id = $1) AS profiles,
              (SELECT count(*)::int FROM public.user_roles WHERE user_id = $1) AS roles,
              (SELECT count(*)::int FROM public.user_roles WHERE user_id = $1 AND role = 'student') AS student`,
      [userId],
    );
    return r.rows[0];
  }
  const denied = await provisionAs(legacyId, false);
  const deniedCounts = await profileRoleCounts(legacyId);
  check("imported role-less provision_user default-denies (role_pending, no profile/role)",
    !denied.ok && denied.code === "42501" && /role_pending/.test(denied.message) &&
    deniedCounts.profiles === 0 && deniedCounts.roles === 0,
    JSON.stringify({ denied, deniedCounts }));

  // Owner grants a role (audited decision in production); now eligible.
  await owner.query(
    "INSERT INTO public.user_roles (user_id, role) VALUES ($1, 'student') ON CONFLICT DO NOTHING",
    [legacyId],
  );
  const eligible = await provisionAs(legacyId, false);
  const eligibleCounts = await profileRoleCounts(legacyId);
  check("after owner role grant, profile provisions with no extra role",
    eligible.ok && eligibleCounts.profiles === 1 && eligibleCounts.roles === 1);
  const eligibleAgain = await provisionAs(legacyId, false);
  check("provision_user idempotent for existing profile",
    eligibleAgain.ok && eligibleAgain.pid === eligible.pid);

  const signupProvision = await provisionAs(newUserId, true);
  const signupCounts = await profileRoleCounts(newUserId);
  check("proven new signup provisions profile + student exactly once",
    signupProvision.ok && signupCounts.profiles === 1 && signupCounts.student === 1);
  await provisionAs(newUserId, true);
  const signupCounts2 = await profileRoleCounts(newUserId);
  check("new-signup provisioning retry stays 1 profile / 1 student",
    signupCounts2.profiles === 1 && signupCounts2.student === 1);

  // --- Blocked / maintenance at session creation (real checker) ---
  const blockedId = randomUUID();
  const blockedEmail = `blocked-${randomUUID().slice(0, 8)}@example.test`;
  const blockedPlan = identityImport.planIdentityImport([{
    id: blockedId,
    email: blockedEmail,
    emailVerified: true,
    name: "Synthetic Blocked",
    passwordHash: await bcrypt.hash(PASSWORD, 10),
    createdAt: new Date("2025-06-01T00:00:00.000Z"),
    updatedAt: new Date("2025-06-01T00:00:00.000Z"),
    profileId: randomUUID(),
    roles: ["student"],
  }]);
  await identityImport.applyIdentityImport(executor, blockedPlan);
  await owner.query(
    "INSERT INTO public.profiles (user_id, name) VALUES ($1, 'Synthetic Blocked') ON CONFLICT (user_id) DO NOTHING",
    [blockedId],
  );
  await owner.query(
    "INSERT INTO public.user_roles (user_id, role) VALUES ($1, 'student') ON CONFLICT DO NOTHING",
    [blockedId],
  );
  await owner.query(
    "INSERT INTO public.user_blocks (user_id, reason, blocked_by, is_active) VALUES ($1, 'synthetic live block', $2, true)",
    [blockedId, newUserId],
  );
  const blockedLogin = await signIn(blockedEmail, PASSWORD);
  check("blocked user login 403, no session minted",
    blockedLogin.status === 403 && (await sessionCount(blockedId)) === 0,
    `status ${blockedLogin.status}`);

  await owner.query(
    "UPDATE public.system_settings SET value = '{\"enabled\": true}'::jsonb WHERE key = 'maintenance_mode'",
  );
  const maintLogin = await signIn(email, NEW_PASSWORD);
  check("maintenance login 503", maintLogin.status === 503, `status ${maintLogin.status}`);
  await owner.query(
    "UPDATE public.system_settings SET value = '{\"enabled\": false}'::jsonb WHERE key = 'maintenance_mode'",
  );
  const maintOff = await signIn(email, NEW_PASSWORD);
  check("login works again after maintenance off", maintOff.status === 200,
    `status ${maintOff.status}`);

  // --- Grant isolation (actual login roles) ---
  async function expectDenied(name, pool, sql) {
    try {
      await pool.query(sql);
      check(name, false, "query unexpectedly succeeded");
    } catch (error) {
      check(name, error.code === "42501", `code ${error.code}`);
    }
  }
  await expectDenied("cd_auth cannot read public.profiles", authPool,
    "SELECT count(*) FROM public.profiles");
  await expectDenied("cd_auth cannot read public.tasks", authPool,
    "SELECT count(*) FROM public.tasks");
  await expectDenied("cd_auth cannot read public.user_roles", authPool,
    "SELECT count(*) FROM public.user_roles");
  await expectDenied("cd_auth cannot TRUNCATE auth tables beyond grants", authPool,
    'TRUNCATE auth."user"');
  await expectDenied("cd_auth cannot CREATE in auth schema", authPool,
    "CREATE TABLE auth.live_probe (id int)");
  await expectDenied("cd_auth cannot execute provision_user", authPool,
    "SELECT cd_private.provision_user('x', true, null)");
  const authRead = await authPool.query('SELECT count(*)::int AS n FROM auth."user"');
  check("cd_auth can read its granted auth tables", authRead.rows[0].n >= 3);
  await expectDenied("cd_runtime cannot read auth.\"user\"", runtimePool,
    'SELECT count(*) FROM auth."user"');
  await expectDenied("cd_runtime cannot read auth.session", runtimePool,
    "SELECT count(*) FROM auth.session");
  await expectDenied("cd_runtime cannot read auth.account (hashes)", runtimePool,
    "SELECT count(*) FROM auth.account");
  await expectDenied("cd_runtime cannot read auth.email_outbox", runtimePool,
    "SELECT count(*) FROM auth.email_outbox");
  const priv = await owner.query(
    `SELECT has_table_privilege('cd_auth','public.profiles','SELECT') AS a,
            has_table_privilege('cd_auth','public.tasks','SELECT') AS b,
            has_table_privilege('cd_runtime','auth.account','SELECT') AS c,
            has_schema_privilege('cd_runtime','auth','USAGE') AS d,
            has_schema_privilege('cd_auth','public','USAGE') AS e`,
  );
  check("privilege matrix: cd_auth no public, cd_runtime no auth",
    priv.rows[0].a === false && priv.rows[0].b === false &&
    priv.rows[0].c === false && priv.rows[0].d === false &&
    priv.rows[0].e === false,
    JSON.stringify(priv.rows[0]));
} catch (error) {
  check("live script completed without exception", false,
    `${error.code || ""} ${String(error.message || error).slice(0, 300)}`);
} finally {
  rmSync(buildDir, { recursive: true, force: true });
  await authPool?.end().catch(() => undefined);
  await runtimePool?.end().catch(() => undefined);
  await owner.end().catch(() => undefined);
}

console.log(`better-auth live: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
