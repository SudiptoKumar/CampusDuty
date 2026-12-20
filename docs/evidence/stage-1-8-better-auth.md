# Stage 1.8 - Better Auth local synthetic

Date: 2026-12-20. Local only: no push, no deploy, no credentials, no
external email, no personal data, no UI change. Input: auth section of
`stage-1-6-recovery.md` (21 users / 19 profiles / 2 profile-less,
all bcrypt, no custom domain, Brevo later).

## Dependencies (pinned exact, registry latest stable)

- `better-auth` 1.7.31, `bcryptjs` 3.0.3, `pg` 8.23.1,
  `kysely` 0.29.10 (PostgresDialect + schemaName), `@types/pg` 8.23.1 (dev).
- OSV (scripts/evidence/osv-scan.mjs): 909 locked versions scanned,
  0 vulnerable. Raw: `evidence/stage-1-8/osv-after.json`.
  (Stage 1.4 baseline: 874 scanned, 0 vulnerable.)

## What was built

- `api/auth/[...all].ts` - Vercel Functions catch-all for
  `/api/auth/*`. Wrapper: Origin allowlist on mutating requests
  (403 `origin_not_allowed`), body-size cap, honest 503
  `not_configured` with missing env names, private no-store headers.
  Node req/res adapter with `bodyParser: false`.
- `api/_lib/better-auth.ts` - `createCampusAuth()` factory +
  env singleton `getCampusAuth()`. pg Pool via `AUTH_DATABASE_URL`
  (fallback `DATABASE_URL`), Kysely PostgresDialect, `schemaName:
  "auth"`, snake_case field map, `generateId: "uuid"`,
  emailAndPassword (verification required, autoSignIn off, reset
  revokes sessions, 1h tokens), DB-backed sessions 7d, cookie cache
  disabled, HttpOnly Secure SameSite=Lax `campusduty` cookies,
  CSRF/origin checks on, trustedOrigins from `APP_ORIGIN` /
  `BETTER_AUTH_URL`, DB-backed rate limits (global 100/60s;
  sign-in 10, sign-up 5, reset/verification 3 per 60s),
  verification identifiers hashed.
- Blocked/maintenance: `databaseHooks.session.create.before` runs the
  access checker (default: `cd_is_blocked`/`cd_maintenance_mode` via
  `DATABASE_URL`) - blocked 403, maintenance/dependency 503, fail
  closed, no session minted. Per-request enforcement in `db.ts`
  unchanged.
- `api/_lib/passwords.ts` - new passwords scrypt (Better Auth
  default); legacy `$2[aby]$` bcrypt verified via bcryptjs, format is
  the upgrade marker; session-create-after hook rehashes to scrypt
  on first successful email sign-in (failure keeps marker, retries
  next login, never blocks the verified login).
- `api/_lib/email-transport.ts` - capture-only transport interface.
  In-memory outbox (tests) and `auth.email_outbox` table capture
  (local/preview). Production without a provider fails closed;
  Brevo single-sender implements the same interface later. Capture
  rows hold live tokens: synthetic/preview only, purge after use.
- `api/_lib/identity-import.ts` - UUID-preserving import plan +
  idempotent executor (pg executor included). Validation collects
  errors (non-UUID, duplicate id/email, non-bcrypt hash) and apply
  refuses a plan with errors. Profile-less users listed in
  `needsProvisioning` for first-login provisioning (existing
  `provisionProfile`). Synthetic fixture mirrors 21/19/2 + 20 role
  rows (student 14, cr 2, admin 2, super_admin 2), 1 without role.
- `api/_lib/auth.ts` - `requireUser` now resolves the Better Auth
  cookie session first. Legacy Supabase JWT behind flag:
  `AUTH_MODE=better-auth|legacy|dual` (default dual),
  `AUTH_LEGACY_JWT_ENABLED=false` disables the legacy leg. Cutover =
  `AUTH_MODE=better-auth`.
- `db/migrations/0003_better_auth.sql` - auth schema, `cd_auth`
  login role (no password; Karn sets it), user/session/account/
  verification/rate_limit/email_outbox, UUID PKs, unique
  (provider_id, account_id), grants to `cd_auth` only, revoked from
  `cd_app`/`cd_runtime`/PUBLIC. NOT applied anywhere.
  (Renumbered 0003: parallel Stage 1.7 owns 0002_canonical.)
- `api/health.ts` - reports `betterAuth` env presence (names only).
- `src/test/setup.ts` - window guard so node-environment suites run.

## Verification (real output, this tree)

- `src/test/better-auth.test.ts`: 17/17 pass (node environment;
  jsdom breaks jose Uint8Array realm checks). Covers bcrypt
  verify/wrong/upgrade marker, scrypt new hashes, 21/19 import
  mapping + idempotent apply + error refusal, signup → capture
  verification → login-before-verify refused → verify (Secure/
  HttpOnly/SameSite=Lax cookie) → get-session → wrong password 401 →
  logout invalidates cookie, reset via capture token revokes
  sessions + anti-enumeration, legacy UUID login upgrades hash to
  scrypt, blocked 403 / maintenance 503 with zero sessions, origin
  rejection, rate limit 429, requireUser flag modes, transport
  selection fail-closed.
- Full suite: 10 files, 64 tests, all pass (includes parallel
  Stage 1.7 test file present in tree).
- `npm run typecheck` exit 0 (app + api configs).
- `npm run build` exit 0. ESLint on touched files: 0 problems.
- No UI touched, so no screenshot.

## Env names (values set by Karn, never in Git/chat)

`AUTH_DATABASE_URL` (cd_auth pooled), `DATABASE_URL` (cd_runtime),
`BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `APP_ORIGIN`, `APP_ENV`,
`AUTH_MODE`, `AUTH_LEGACY_JWT_ENABLED`, `AUTH_EMAIL_TRANSPORT`
(`capture` local/preview only). `DIRECT_URL` stays out of Vercel.

## NOT VERIFIED

- Live Neon: migration 0003 not applied; pg Pool + schemaName +
  snake_case mapping + schema validation not run against a real
  Postgres (memory adapter only). `cd_auth` password/connection and
  grant isolation unproven live.
- Vercel routing precedence (`/api/auth/session` vs `[...all]`),
  Node adapter body streaming, and cookie behaviour on the real
  domain - no deploy in this stage.
- Real identity import (21 accounts) not run; fixture is fictional.
  A→logout→B browser isolation offline not tested (no UI wiring yet;
  frontend still on Supabase auth).
- Email deliverability: capture only. Brevo account, single-sender
  verification, inbox/spam test all outstanding.
- Rate-limit table behaviour under concurrent serverless instances
  (DB-backed by design, proven only on memory adapter).
- Background-task handling: no `waitUntil` handler wired; email send
  is awaited in-request, which is correct but slower. Revisit if
  Brevo latency matters.
