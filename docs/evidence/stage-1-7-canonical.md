# Stage 1.7 - Canonical schema + RLS (local only)

Date: 2026-12-20. Branch `feature/neon-foundation`. Not pushed,
not deployed, not applied to Neon/Preview/Production. Dump not
opened; columns from `src/integrations/supabase/types.ts` +
`docs/schema-reconciliation.md`, authorization spec from
`docs/evidence/stage-1-6-recovery.md`.

## Files

- `db/migrations/0002_canonical.sql` - 35 tables, 322 columns,
  10 enums, 18 FKs, 15 unique constraints (+ partial unique
  `profiles.username`), 109 indexes, 15 triggers (12 `updated_at`,
  3 share-code/slug), `cd_private` schema (19 functions incl.
  trigger functions), roles `cd_app` NOLOGIN / `cd_runtime` LOGIN
  (inherits `cd_app`) / `cd_auth` LOGIN (isolated `cd_auth` schema
  only), RLS ENABLE + FORCE 35/35, 125 `cd_app` policies + 35
  explicit migration-owner policies, minimum grants (column-level
  UPDATE; protected profile/ownership columns excluded).
- `db/migrations/0002_rollback.sql` - destructive pre-import
  rollback (drops 35 tables, schemas, enums, cd roles; does not
  recreate the 0001 pilot shape).
- `db/tests/fixtures-synthetic.sql` - fictional A/B/CR/ADMIN/SUPER/
  BLOCKED/DELETED (`@example.invalid`), rows in all 35 tables,
  idempotent reload.
- `db/tests/authz-matrix.mjs` + generated `authz-matrix.json` -
  8 actors × 4 ops × 35 tables = 1,120 decisions
  (allow 211, conditional 121, deny 788).
- `db/tests/authz-live.test.mjs` - 41 representative live checks
  via psql `SET ROLE cd_runtime` + transaction-local `app.user_id`.
- `src/test/authz-matrix.test.ts` - 9 vitest tests tying matrix
  classification to the migration text.

## Key decisions / conflicts resolved

- `admin_audit_logs` name kept (recovery doc authoritative over
  reconciliation `audit_logs` rename).
- `tasks` has 16 columns in types.ts (`submission_status`),
  reconciliation said 15; types.ts wins.
- `user_blocks`: `is_active`, history rows, no `UNIQUE(user_id)`;
  blocked = active AND (no expiry OR expiry > now), plus
  soft-deleted/shadow-banned profiles. 0001 pilot shape upgraded
  in place (unique dropped, `updated_by` added to
  `system_settings`, maintenance seed `{"enabled": false}`).
- Blocked/soft-deleted: denied everywhere except own-profile read.
  Anonymous: only token/code shared-link function (payload only,
  expiry enforced, view counted) + maintenance boolean function.
- DM sender/receiver only, no admin read; receiver UPDATE limited
  to `is_read` column. Notifications recipient-only, direct insert
  denied (`create_activity_notification()` same-transaction API).
- Profiles: other students only via `public_profile()` projection
  honoring every `show_*`; tutor published fields via
  `public_tutor_profiles()`; poll others via aggregate counts only.
- Admin tables (`user_roles`, `user_blocks`, `admin_audit_logs`,
  `system_settings`): no direct student access; audit append-only;
  `super_admin` grants require super_admin; provisioning via
  `provision_user()` (profile + student role, idempotent).
- `study_rooms` owner-only + members-by-owner per recovery spec
  (reconciliation had authenticated-view/join; recovery wins,
  flagged for gate).
- Notify triggers not ported; API same-transaction insert instead
  (reconciliation disposition). Compatibility wrappers
  `cd_is_blocked`/`cd_maintenance_mode`/`cd_current_user_id` kept
  for `api/_lib/db.ts`; pilot `db/tests/rls-pilot.test.mjs` is
  superseded (its `ON CONFLICT (user_id)` block insert no longer
  matches canonical `user_blocks`).
- Defaults for insert-optional non-null columns inferred from
  types.ts optionality + pilot DDL; nullable columns default NULL.

## Verification (local PostgreSQL 18.7, socket-only scratch, removed)

- Fresh apply 0002: OK. Replay 0002: OK (idempotent).
- Fixtures load ×2: OK. Live authz: 41 pass, 0 fail.
- Upgrade path 0001 pilot (+ seeded pilot rows) → 0002 → replay:
  OK, 35 tables, pilot policies replaced, block history row
  accepted, fixtures load OK.
- Rollback: OK (0 tables/roles/enums left); re-apply + fixtures +
  live 41/41 after rollback: OK.
- Vitest `src/test/authz-matrix.test.ts`: 9 pass.
- Typecheck: no errors in Stage 1.7 files; `npm run typecheck`
  still fails on pre-existing untracked `api/_lib/better-auth.ts`
  (3 errors, other work in tree, not Stage 1.7).

## NOT VERIFIED

- Neon/Preview application, Better Auth `cd_auth` schema contents,
  real-data import, exact source DDL defaults/checks (dump not
  opened), concurrency isolation under pooled connections.
- Numbering collision in tree: `db/migrations/0002_better_auth.sql`
  (parallel work) vs `0002_canonical.sql`/`0002_rollback.sql` -
  renumber one line before any real migration run.
