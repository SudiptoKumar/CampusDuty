# Stage 1.9A-H backend evidence

Backend only. No frontend change, no push, no deploy, no account
created, no real email sent. All verification below is local:
unit tests with mock fetch/pool, plus a scratch PostgreSQL 16
cluster (synthetic data, deleted after the run).

## What changed

- **Build gate**: `npm run build` is now
  `npm run typecheck && vite build` (app + api typechecks are
  mandatory before bundling). All `!result.ok` patterns in `api/`
  are explicit `ok === false` narrowing.
- **Forward migrations** (0003 untouched, all idempotent):
  - `0004_auth_repair.sql` - auth schema convergence: table/column
    existence (incl. `rate_limit`, `email_outbox`), `origin` marker
    backfill + default + NOT NULL + check, `id` defaults on every
    auth table, unique/lookup indexes, session/account FKs,
    cd_auth-only grants, FORCE RLS + `cd_auth_all` policies.
  - `0005_provisioning.sql` - re-asserts
    `cd_private.provision_user(text, boolean, text)` exactly as the
    API calls it (provision-signup hook, `withUserDb`,
    `readBootstrapData`): idempotent profile + student only for a
    proven new signup; imported role-less raises `role_pending`
    (42501) and inserts neither row. Unique conflict targets and
    execute grants (cd_app only) ensured.
  - `0006_email_delivery.sql` - durable outbox columns `status`,
    `attempts`, `next_attempt_at`, `last_attempt_at`, `last_error`,
    `provider_message_id`, `dedupe_key` (UNIQUE), `updated_at`
    (trigger), status/attempts checks, retry index, cd_auth-only
    grants/RLS. Existing captured rows are backfilled with the same
    sha256 dedupe hash the transport computes.
- **Origin validation**: `missingAuthEnv` requires BOTH `APP_ORIGIN`
  and `BETTER_AUTH_URL`, bare http(s) origins, exactly equal
  (mismatch reported as `APP_ORIGIN!=BETTER_AUTH_URL`). App-API
  mutations (POST/PATCH/PUT/DELETE) go through the guard in
  `api/_lib/guard.ts`: with `APP_ORIGIN` set, the `Origin` header
  must match exactly; preview/production without `APP_ORIGIN` fail
  closed; no-Origin is tolerated only in local/development/test.
  The Better Auth handler keeps its own origin allowlist.
- **Brevo transport** (env-only): `AUTH_EMAIL_TRANSPORT=brevo` with
  `BREVO_API_KEY`, `AUTH_EMAIL_FROM`, `AUTH_EMAIL_FROM_NAME`,
  optional `AUTH_EMAIL_REPLY_TO`. Durable enqueue into
  `auth.email_outbox` first (dedupe key = sha256 of
  kind+recipient+token), claim, one attempt via
  `POST https://api.brevo.com/v3/smtp/email`, then mark
  sent/failed with attempts, backoff `next_attempt_at`, sanitized
  `last_error` (e.g. `brevo_http_401`) and `provider_message_id`.
  Plain-text + HTML templates, one link, no tags/params/tracking
  fields. Brevo has no per-message tracking switch: disabling or
  anonymizing transactional open/click tracking is an account-level
  Brevo setting for the owner. Preview: `AUTH_EMAIL_ALLOWLIST`
  (exact addresses and/or domains) is required and enforced -
  non-allowlisted recipients are enqueued `suppressed`, never sent.
  Capture transport is refused in production.
- **Readiness health** (`GET /api/health`): 503 with missing NAMES
  only when database/auth/email env is missing or misconfigured
  (including origin mismatch), and - when connection strings are
  present - when live objects are absent (`db:auth.rate_limit`,
  `db:auth.email_outbox.dedupe_key`, `db:cd_private.provision_user`,
  connection failures as `db:*_connection`). No values ever.
- **Bootstrap** (`GET /api/bootstrap`): one call returns
  `{state, user, profile, roles, role, permissions}`. Role-less
  authenticated identity: 200, `state="role_pending"`, `role=null`,
  all permissions false - no student fallback. Eligible identities
  (proven new signup, or role-holder without profile) are
  provisioned idempotently in the same transaction;
  blocked/maintenance/dependency stay 403/503.

## Verification (local, synthetic)

- `src/test/stage19ah-backend.test.ts`: mutation origin, strict
  auth origins, email env/allowlist, Brevo mock fetch + mock pool
  (enqueue-before-send, payload shape, dedupe, suppression, failure
  marking, no key leakage), health origin mismatch / missing email /
  missing DB objects, bootstrap role_pending + hierarchy.
- Scratch PostgreSQL: 0002 → 0003 → 0004 → 0005 → 0006 apply, then
  0004/0005/0006 re-apply (idempotent). Repair path verified from
  pre-created broken auth tables (no origin, no id defaults, missing
  `rate_limit`/`email_outbox`). Provisioning: new signup gets
  profile+student once; imported role-less raises `role_pending`,
  inserts nothing. Grants: cd_auth cannot read `public.profiles`,
  cd_runtime cannot read `auth.email_outbox`, only cd_app can
  execute `provision_user`.
- Scratch-DB code check (temporary test, removed after run):
  `evaluateHealth` probe ready against the migrated schema,
  `readBootstrapData` role_pending vs new-signup provisioning,
  Brevo transport writing a `sent` outbox row via cd_auth with a
  mock fetch. No real Brevo call was made.

## Not done / owner decisions

- Migrations are NOT applied to any live database; no deploy.
- No Brevo account/sender exists yet: `BREVO_API_KEY`,
  `AUTH_EMAIL_FROM`, `AUTH_EMAIL_FROM_NAME` must be set by the
  owner, and Brevo transactional tracking disabled/anonymized in
  Brevo account settings, before production email can flow.
- Failed outbox rows record `next_attempt_at` but there is no retry
  worker/cron yet; a caller retry re-attempts the same deduped row.
- Preview allowlist suppression is terminal for that token; a new
  verification/reset request mints a new token/row.
