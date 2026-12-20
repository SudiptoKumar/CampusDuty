# Stage 1.9 - G14 policy export + G17 schema diff disposition (local only)

Date: 2026-12-20. Branch `feature/neon-foundation`. No push, deploy,
cloud, or real data in docs/code. Counts and object names only; no
personal data, emails, hashes, or UUIDs printed or committed.
Outputs: `docs/policy-diff.md` (Stage 1.9 G14 section),
`docs/schema-diff-disposition.md`, defect fix in
`db/migrations/0002_canonical.sql`. Authz tests, identity-import, and
better-auth files untouched (parallel workers).

## Method

- Canonical: isolated PostgreSQL 16 cluster (`/usr/lib/postgresql/16/bin`),
  own `/tmp` data dir, socket only (`listen_addresses=''`), stopped and
  deleted after. Applied `0002_canonical.sql` fresh, replayed it, and
  separately applied `0001_stage1_foundation.sql` → `0002` → replay.
  All OK, before and after the G17 defect fix (final run is post-fix).
- Source: private dump restored into isolated socket-only PostgreSQL 18
  (`pg_restore` 18.7; dump format is newer than PG16 tools) with
  `--no-owner --no-privileges --section=pre-data --section=post-data`
  (schema only, no row data loaded) after pre-creating Supabase
  platform roles (`anon`, `authenticated`, `service_role`, etc.).
  Restore errors: 6, all unavailable platform extensions
  (pg_cron/pg_net/supabase_vault create + comment). One additional
  count-only check restored `user_activity_notifications` data alone
  to count `reference_id` shapes (no values read out). Cluster stopped
  and deleted after.
- Code replay: parsed 56 files in `supabase/migrations/` in order,
  comments stripped, keyed by (schema, table, exact policy name).
- Inventories: `pg_policies`, `pg_class`/`pg_namespace`,
  `pg_constraint`, `pg_indexes`/`pg_index`, `pg_trigger`, `pg_proc`
  (extension-owned separated via `pg_depend`), `information_schema.columns`.

## G14 counts

Destination `pg_policies` (35 public tables): **160 total, all
PERMISSIVE, 0 RESTRICTIVE**; roles `{cd_app}` 125, `{postgres}`
(migration owner) 35; commands: cd_app SELECT 35 / INSERT 34 /
UPDATE 29 / DELETE 27, owner ALL 35. RLS ENABLE+FORCE 35/35.
Per-table export in `docs/policy-diff.md`. Fresh, replay, and
0001-upgrade databases all export 125 + 35 on 35 tables.

Owner-policy proof: 35 × `cd_owner_all FOR ALL TO <owner>
USING(true) WITH CHECK(true)`; `cd_runtime` member of `cd_app` only,
not of owner; `cd_auth` not in `cd_app`, 0 public-table privileges;
cd roles own 0/35 tables, no SUPERUSER/BYPASSRLS. Synthetic runtime
test: B sees own profile only (1), 0 of A's teachers; A sees 1/1;
anonymous 0; B update/delete of A = 0 rows; B insert for A = RLS
error. Dropping `cd_owner_all` in-transaction changed runtime
visibility by 0 (rolled back). Conclusion: 125 + 35 = 160 reconciles;
owner policies cannot broaden `cd_runtime`/`cd_app` access.

Historical: code replay 142 creates − 14 effective drops (15 drops,
1 no-op on `user_activity_notifications`) = **128**. Live dump
**128 = 121 public + 7 storage**, identical (schema, table, name)
set, per-table delta 0/36 tables. Source roles `{public}` 110,
`{authenticated}` 18 (15 public + 3 storage); commands public
SELECT 36 / INSERT 34 / UPDATE 25 / DELETE 26, storage 2/2/1/2; all
PERMISSIVE. Stage 1.6's 110 = the `{public}` subset; the 18 delta =
`TO authenticated` policies that failed that restore for the missing
role. Cause VERIFIED: restore artifact, zero live drift.

## G17 counts

| Object | Source | Canonical (post-fix) |
|---|---:|---:|
| Public tables | 35 | 35 (identical names) |
| Public columns | 322 | 322 (identical names; profiles 44 = 44; 3 type diffs) |
| Enums | 10 / 40 labels | 10 / 40 identical |
| Public FKs | 28 (18 →public, 10 →auth.users) | 18 (all 18 kept, same ON DELETE) |
| Public indexes | 76 (35 PK + 20 unique + 21 plain) | 111 (35 + 18 + 58); 45 same + 19 renamed + 12 removed; +47 added |
| Unique constraints | 19 (17 distinct sets) | 17 |
| Check constraints | 7 | 12 (7 kept + 5 added) |
| Public triggers | 18 | 15 (15 kept, 3 notify replaced) |
| Functions non-extension | 42 public (+51 platform) | 22 (19 cd_private + 3 public wrappers) |
| Extension-owned functions | 50 (extensions schema) | 36 (pgcrypto in public) |
| Platform tables | auth 27, storage 10, realtime 9, supabase_migrations 1 | 0 (cd_auth schema empty in 0002) |

`reference_id` shape count: 12 total, 0 null, 12 UUID-shaped,
0 non-UUID.

## Defect fix (only canonical SQL change)

Missing source constraints restored in `0002_canonical.sql`, guarded
and idempotent: `uq_tutor_profiles_user_id`,
`uq_study_rooms_invite_code`, `ck_classroom_posts_semester`,
`ck_post_reactions_emoji`, `ck_profiles_username_format`.
Effect: unique constraints 15 → 17, checks 9 → 12, indexes
109 → 111. Final verification run (fresh + replay + 0001-upgrade +
runtime proof + source restore) executed after the fix; numbers
above are from that run.

## NOT VERIFIED

- Policy/function expression bodies, column defaults (names/counts/
  roles/commands/constraint and index definitions only).
- Neon/Preview application, real-data import, API parity for the 25
  removed RPC functions.
- pgcrypto installed into `public` (36 functions) rather than a
  private schema: noted in disposition, not changed here.
