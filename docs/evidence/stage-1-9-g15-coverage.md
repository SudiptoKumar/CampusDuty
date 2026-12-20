# Stage 1.9 G15 - Machine authz coverage (local only)

Date: 2026-12-20. Branch `feature/neon-foundation`. Not pushed,
not deployed, no cloud/Neon, no real data. Local PostgreSQL 16
(`/usr/lib/postgresql/16/bin`), own `/tmp` socket-only cluster
created and removed by the harness, synthetic fixtures only.

## Result (exact)

- Matrix decisions executed: **1,120** (8 actors × 4 ops × 35
  tables; allow 226, conditional 106, deny 788 after the fixes
  below).
- Outcomes executed: **1,241** = 999 standard + 121 qualifying +
  121 non-qualifying. Every conditional decision ran both a
  qualifying (expected allow) and a non-qualifying row/context
  (expected deny) scenario: 106 second scenarios. The 15 cells
  reclassified conditional → allow (fix 1) also ran both scenarios,
  both expected allow: 15 more second scenarios.
- **Pass 1,241 / Fail 0 / Skip 0.** Expected-allow outcomes 347,
  expected-deny outcomes 894. Zero unexplained mismatches.
- Existing representative live checks: **41 pass, 0 fail**
  (`db/tests/authz-live.test.mjs`, fresh cluster, current
  `0002_canonical.sql` + fixtures).

Per actor (outcomes/pass/fail/skip): anonymous 142/142/0/0,
student_a 159/159/0/0, student_b 164/164/0/0, cr 164/164/0/0,
admin 166/166/0/0, super_admin 166/166/0/0, blocked 140/140/0/0,
soft_deleted 140/140/0/0.
Per op: select 323/323/0/0, insert 352/352/0/0,
update 284/284/0/0, delete 282/282/0/0.
Per table: 32 outcomes for tables with no conditional/reclassified
cells, up to 42 (`post_comments`, `post_reactions`); full counts
in the results JSON.

## Files

- `db/tests/authz-coverage.mjs` - harness. Bootstraps its own
  `/tmp` socket cluster (initdb/pg_ctl as `postgres` via `su` when
  run as root), applies `0002_canonical.sql` +
  `fixtures-synthetic.sql`, executes every outcome as restricted
  `cd_runtime` (`SET ROLE` + transaction-local `app.user_id`;
  anonymous = empty identity), stops and removes the cluster.
  `CD_COVERAGE_PGHOST` reuses an existing scratch cluster instead.
- `db/tests/authz-coverage-results.json` - machine-readable:
  totals, counts per actor/op/table, failures list (empty), skips
  list (empty), and all 1,241 outcomes with expected/actual.
- `db/tests/authz-matrix.mjs` / `.json` - fix 1 (below),
  regenerated: 1,120 decisions, allow 226 / conditional 106 /
  deny 788 (was 211 / 121 / 788).
- `db/migrations/0002_canonical.sql` - fixes 2 and 3 (below).
- `db/tests/fixtures-synthetic.sql`, `db/tests/authz-live.test.mjs`
  - parallel-work adaptations (below), no check removed.

## Attempt design

Every outcome is its own transaction, rolled back; setup rows
(actor-owned teacher/subject/term/class prerequisites, fresh
poll/post/link/notification, private/inactive/sold/mismatched
rows) are inserted by the migration owner before `SET ROLE`,
inside the same transaction, so fixture state is preserved.

- SELECT: target fixture-row visibility (`count(*) = 1`), or the
  `cd_private` function route where the matrix scope is
  function-only (`public_profile`, `shared_link_by_token`,
  `maintenance_mode`, `poll_vote_counts`); the non-qualifying
  scenario for route conditionals is the direct table read (or
  expired token for shared links).
- INSERT: new row owned/shaped by the actor (matrix-header
  exceptions: `study_room_members` adds CR to A's room,
  `user_roles` grants a role to B, `user_blocks` blocks B,
  `system_settings` creates a key, `user_activity_notifications`
  via `create_activity_notification()`; its non-qualifying
  scenario is the direct insert). FK-conditional inserts qualify
  with actor-owned prerequisites and fail against another owner's;
  existence conditionals (`import_history`, `poll_votes`,
  moderator `post_*`) fail against a nonexistent parent;
  `user_notification_reads` fails against the inactive
  notification for students (policy subquery is RLS-filtered) and
  a nonexistent one for moderators.
- UPDATE: target fixture row, one granted column (no-grant tables
  attempt a column anyway: permission denied = deny).
  `system_settings` conditional: `updated_by` = self vs other.
  `user_roles` admin conditional: change to `cr` vs `super_admin`.
- DELETE: target fixture row. `user_roles` admin conditional:
  delete A's student role vs SUPER's `super_admin` role.
- Blocked/soft-deleted act on their own profile row (own-profile
  exception); profile insert for them is attempted against the
  existing profile so RLS `ok()` denies before the unique
  conflict (deleting it in setup would un-delete the actor).
  Authenticated profile/tutor inserts clear the actor's existing
  row in setup (unique `user_id`).
- Actual allow = statement succeeds and returns/affects the row
  (or function returns non-null/true). Actual deny = 0 rows /
  count 0 / function null/false / SQLSTATE 42501. Any other
  SQLSTATE (unique/FK/check/…) is a harness defect and counts as
  FAIL, never as deny. No outcome was skipped.

## Fixes (each mismatch found, none unexplained)

1. **Matrix misclassification, 15 cells conditional → allow**
   (`authz-matrix.mjs`). The policy condition cannot fail for
   these actors, so a non-qualifying scenario does not exist:
   moderator (`cr`/`admin`/`super_admin`) SELECT on
   `app_notifications` (inactive row visible), `campus_events`
   (faculty-mismatched non-global event visible),
   `post_comments` and `post_reactions` (row on a private post
   visible); `super_admin` INSERT/UPDATE/DELETE on `user_roles`
   (including granting/changing/removing `super_admin`). The
   harness still executes both scenarios for these cells, both
   expected allow, and fails if the matrix regresses to
   conditional. Also corrected `tutor_profiles` select scope
   wording: active rows are directly readable, not function-only.
2. **`maintenance_mode()` leaked to blocked/soft-deleted**
   (`0002_canonical.sql`). Matrix/spec: blocked/soft-deleted are
   denied everywhere except own-profile read, but the function
   returned the boolean to them (anonymous/authenticated access
   is intended). It now returns NULL for a blocked/soft-deleted
   identity; anonymous and authenticated callers are unchanged.
3. **`classroom_posts` INSERT … RETURNING always failed RLS**
   (`0002_canonical.sql`). The SELECT policy was
   `can_view_post(id)`; that function re-queries the table under
   the statement snapshot, cannot see the just-inserted row, and
   the RETURNING visibility check denied every author (5 outcomes
   failed before the fix; insert without RETURNING worked). The
   policy is now the identical predicate inlined on row columns
   (author / moderator / published-everyone faculty+semester
   match, via existing `current_faculty()` and new
   `current_semester()` helper with the same revoke/grant
   pattern). Policy count unchanged (125 `cd_app` policies).
   `can_view_post` remains for comments/reactions/bookmarks,
   where the post pre-exists.

Parallel-work adaptations (Stage 1.9 G16/G17 landed in the same
tree during this task; not G15 findings): fixture reaction emoji
`like` → `👍` (new `ck_post_reactions_emoji` rejected the
fixture, so fixtures could not load); live-test `provision_user`
calls pass the proven-signup assertion `true` (G16 default-deny
otherwise raises `role_pending` for the new identity). Harness
attempts use constraint-valid emoji and respect the new
`unique(user_id)` on `tutor_profiles`.

## Verification

- `node db/tests/authz-coverage.mjs` (own cluster):
  `1241 outcomes (1120 decisions + 121 second scenarios),
  1241 pass, 0 fail, 0 skip`, exit 0. Before fix 3 it reported
  exactly the 5 `classroom_posts` insert failures above.
- `node db/tests/authz-live.test.mjs` (fresh cluster):
  `authz live: 41 pass, 0 fail`.
- `node db/tests/authz-matrix.mjs`: `1120 decisions (allow 226,
  conditional 106, deny 788)`.

## NOT VERIFIED

- Neon/Preview/Production application (local only, by design).
- Concurrency/pooling behaviour of `app.user_id` under a real API
  connection pool; each outcome here is a fresh connection.
- Anything outside the 35-table matrix (Better Auth `cd_auth`
  schema, identity files - parallel work, untouched).
