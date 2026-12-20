# Stage 1.9 - G16 role reconciliation + Better Auth cd_auth live proof

Date: 2026-12-20. Local only: no push, no deploy, no cloud, no
credentials in code/docs, no external email, no real data in code or
docs. Counts only from the private dump; synthetic data only in tests.

## G16 counts (private dump, counts-only queries)

Method: own isolated PostgreSQL 16.16 cluster in `/tmp` (socket
only, `listen_addresses=''`, stopped and removed after). The dump's
archive format (1.16) is newer than PG16 `pg_restore` supports, so
the selective restore used `pg_restore` 18.7 into the PG16 cluster,
restoring only `auth.users`, `public.profiles`, `public.user_roles`
(`--no-owner --no-privileges`, pre-created `auth` schema + 3 public
enums). Restore result: 21 / 19 / 20 rows, 1 ignored error
(`transaction_timeout` unrecognized on PG16). Queries selected counts
only - no emails, names, UUIDs, or hashes were printed or recorded.

| Fact | Count |
|---|---:|
| auth.users / profiles / user_roles rows | 21 / 19 / 20 |
| Role rows by role | student 14, cr 2, admin 2, super_admin 2 |
| Distinct holders by role | student 14, cr 2, admin 2, super_admin 2 |
| Distinct role holders (any role) | **15** |
| Multiple-role accounts | **4** (exactly 1 role: 11; exactly 2: 3; 3+: 1) |
| Elevated distinct (cr/admin/super_admin) | **4** |
| Admin/super_admin distinct | **2** |
| Elevated also student / elevated without student | 3 / 1 |
| Role-less users | **6** |
| Profile-less users | **2** |
| Both profile-less and role-less | **2** |
| Profile-less only (has role) | 0 |
| Role-less only (has profile) | 4 |
| Complete (profile + role) | 15 |
| Profile-less verified / banned-or-deleted | 2 / 0 |
| Role-less verified / banned-or-deleted | 6 / 0 |
| Orphan profiles / orphan role rows | 0 / 0 |
| Duplicate profile user_id groups / duplicate (user_id, role) | 0 / 0 |

This overturns the Stage 1.6 assumption of 1 role-less user: 20 role
rows are held by 15 distinct users. `docs/account-reconciliation.md`
is rewritten with these counts and the auto-student step removed.

## Default deny: no auto-student for imported identities

- `api/_lib/identity-import.ts` - plan now classifies
  `pendingRoleDecision` (role-less, default deny),
  `pendingVerification` (profile-less unverified), and
  `needsProvisioning` (profile-less ONLY when verified + holds a
  role). Counts include distinct holders, multi-role, elevated /
  admin-super distinct, and the full overlap partition. Unknown or
  duplicate roles are plan errors. The import assigns no role and
  creates no profile. Synthetic fixture mirrors G16 counts exactly
  (15 holders, 4 multi-role, 6 role-less, both profile-less
  role-less; combinations invented, counts exact):
  `needsProvisioning` 0, `pendingRoleDecision` 6.
- `db/migrations/0002_canonical.sql` - `cd_private.provision_user`
  is now `provision_user(display_name, grant_default_student=false,
  profile_email)`. Profile-less + role-less + no grant raises
  `role_pending` (42501), inserting neither profile nor role.
  Profile-less + role holder provisions with no extra role. The
  student grant happens only when the server asserts a proven new
  signup (`grant_default_student=true`, never client input).
  Existing profile returns unchanged, no role granted. The old
  1-argument overload is dropped; 1-argument calls now default-deny.
- `api/_lib/access.ts` / `api/_lib/db.ts` - `role_pending` 403
  decision, `provisioningEligibility()` (verified auth + role, or
  proven new signup), API provisioning goes through
  `provision_user` with the grant asserted only for
  `origin === "new-signup"`, and a role-count gate denies role-less
  identities (including profile holders) with rollback.
- New-signup distinction (`api/_lib/auth.ts` `identityOrigin`):
  verified auth row created strictly after
  `IDENTITY_IMPORT_CUTOVER_AT` (owner-set at import) is a new signup;
  imported rows keep pre-cutover `created_at`. Unset/unparsable
  cutover, missing/equal/earlier `created_at` all fail closed to
  `imported-or-unknown`.
- Role grants for the 6 pending accounts are an explicit owner/admin
  decision audited in `admin_audit_logs`; nothing grants them
  automatically at import, provisioning, or first login.

## AUTH_MODE default: no silent Supabase fallback

- `authMode()`: unset, `better-auth`, or any unrecognized value →
  `better-auth`. Legacy Supabase JWT runs only on explicit
  `AUTH_MODE=legacy` or `AUTH_MODE=dual`
  (`AUTH_LEGACY_JWT_ENABLED=false` still disables the dual leg).
- `api/health.ts` readiness follows the mode: Supabase env alone no
  longer makes the default mode ready; reports `authMode`.
- `missingAuthEnv()` / `getCampusAuth()`: `AUTH_DATABASE_URL`
  (cd_auth) is required specifically - `DATABASE_URL` (cd_runtime)
  is never substituted for the auth schema.
- Blocked/maintenance checker (`pgAccessChecker`) now sets
  transaction-local `app.user_id` before calling `cd_is_blocked`;
  the identity-less call always returned not-blocked (caught by the
  live test design, fixed before first live run).

## Better Auth live pg integration (real, local)

Script: `db/tests/better-auth-live.mjs`. Own PG16 socket cluster,
fresh database, applies `0002_canonical.sql` then
`0003_better_auth.sql` as owner, generates synthetic
`cd_auth`/`cd_runtime` passwords in memory (set on the scratch
cluster only, never printed/committed), compiles the real TS modules
(temp build dir removed after), and drives `getCampusAuth()` env
wiring (`AUTH_DATABASE_URL`=cd_auth, `DATABASE_URL`=cd_runtime,
capture email transport, `AUTH_MODE` unset). Synthetic
`@example.test` accounts only; verification/reset mail captured in
`auth.email_outbox`, nothing sent externally.

Result: **51 pass, 0 fail**, twice - fresh database and replay on
the same database (migrations idempotent). Covered:

- AUTH_MODE default better-auth; bearer-only unauthorized; legacy
  path never called.
- Signup → capture verification → login-before-verify refused →
  verify (HttpOnly/SameSite=Lax cookie) → get-session → wrong
  password 401.
- Session revoke: DB session deletion kills the cookie; logout
  invalidates; reset via capture token revokes sessions, old
  password 401, new password 200.
- Legacy bcrypt import via `PgIdentityImportExecutor`: idempotent
  apply, wrong password 401, login 200, UUID preserved in session,
  hash upgraded bcrypt → scrypt, second login via scrypt.
- `provision_user`: imported role-less default-denies
  (`role_pending`, 0 profiles / 0 roles); after an owner role grant
  the profile provisions with no extra role and is idempotent;
  proven new signup provisions profile + student exactly once,
  retry stays 1/1.
- Blocked user login 403 with zero sessions minted (real
  `cd_is_blocked` checker); maintenance login 503; login recovers
  after maintenance off.
- Grant isolation as the actual login roles: `cd_auth` cannot read
  `public.profiles` / `public.tasks` / `public.user_roles`, cannot
  TRUNCATE auth tables, cannot CREATE in the auth schema, cannot
  execute `provision_user`, and can read its granted auth tables;
  `cd_runtime` cannot read `auth."user"` / `auth.session` /
  `auth.account` / `auth.email_outbox`. Privilege matrix:
  `cd_auth` public-schema usage false (default PUBLIC usage revoked
  in 0002+0003 - first live run caught this at 50/51),
  `cd_runtime` auth-schema usage false.

## Unit verification (real output, this tree)

- `npx vitest run`: 10 files, **72 tests, all pass** (includes
  updated G16 import counts, default-deny eligibility, AUTH_MODE
  default/garbage, identityOrigin cutover, session 401-by-default /
  503-explicit-legacy).
- `npm run typecheck`: exit 0 (app + api configs).
- ESLint on touched files: 0 problems.
- No UI touched, so no screenshot.

## Env names added (values set by Karn, never in Git/chat)

`IDENTITY_IMPORT_CUTOVER_AT` (import instant; unset = default deny
for everyone role-less, including new signups, until set).
`AUTH_MODE` now optional; set only for explicit `legacy`/`dual`
migration windows.

## NOT VERIFIED / open

- Neon/Preview/Production: migrations 0002+0003 not applied there;
  `cd_auth` password/connection on Neon, Vercel routing/cookies, and
  Brevo email remain outstanding (Stage 1.8 list unchanged).
- Real identity import (21 accounts) not run; owner role decision
  for the 6 pending accounts outstanding. Whether the 2
  profile-less accounts own app data rows still needs the rehearsal
  count-only check.
- `db/tests/authz-live.test.mjs` (parallel-owned, not touched here):
  its `provision_user('Synthetic New')` check expects a profile for
  a role-less identity via the 1-argument call. That now raises
  `role_pending` by design (verified directly against the scratch
  cluster); the check needs `provision_user('Synthetic New', true)`
  for the new-signup case plus a default-deny case.
- A→logout→B browser isolation offline still not tested (no UI
  wiring yet; frontend still on Supabase auth).
- The empty `cd_auth` schema created by 0002 (parallel canonical
  work) remains; Better Auth tables live in schema `auth` per 0003.
  `cd_runtime` has no usage on either.
