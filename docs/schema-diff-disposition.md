# Campus Duty - schema diff disposition (Stage 1.9 G17)

Date: 2026-12-20. Counts and object names only; no row data, emails,
hashes, or UUIDs. Source inventory: private dump restored schema-only
(pre/post-data sections, `--no-owner --no-privileges`, platform roles
pre-created) into an isolated socket-only PostgreSQL 18 cluster, plus
one count-only check on `user_activity_notifications.reference_id`
shape. Canonical inventory: `0002_canonical.sql` applied fresh +
replayed, and `0001` → `0002` → replay, on isolated socket-only
PostgreSQL 16. Both clusters stopped and deleted. Evidence:
`docs/evidence/stage-1-9-g14-g17.md`. Policy detail:
`docs/policy-diff.md`.

Comparable scopes: source application schema is `public` (35 tables);
`auth`/`storage`/`realtime`/`extensions`/`graphql*`/`vault`/
`supabase_migrations` are Supabase platform, dispositioned as
platform/removed below, never silently merged into the public counts.
Canonical application scope is `public` (35 tables) + `cd_private`
(helpers) + `cd_auth` (schema only in `0002`; Better Auth tables are
Stage 1.8 scope, 0 tables here). Headline numbers from the gate brief
(FK 28 vs 18, index 76 vs 109, trigger 18 vs 15, functions 42 vs 19)
are reconciled exactly below; two of them change after the defect fix
in this stage (index 109 → 111) and one was a partial scope
(functions 19 = `cd_private` only; canonical total is 22).

## Summary reconciliation

| Object (public unless noted) | Source | Canonical | Reconciliation |
|---|---:|---:|---|
| Tables | 35 | 35 | identical name set, 0 added, 0 removed |
| Columns | 322 | 322 | identical (table, column) set; 3 type differences |
| Enums | 10 types / 40 labels | 10 / 40 | identical, label order identical |
| Foreign keys | 28 | 18 | 18 kept + 10 to `auth.users` removed |
| Indexes | 76 | 111 | 45 same name/def + 19 renamed same-def + 12 removed = 76; 45 + 19 + 47 added = 111 |
| Unique constraints | 19 | 17 | 17 distinct source column sets kept (2 source duplicates dropped) |
| Check constraints | 7 | 12 | 7 kept (4 pre-existing + 3 restored) + 5 added |
| Triggers | 18 | 15 | 15 kept (renamed) + 3 notify removed/replaced |
| Functions (non-extension) | 42 public | 22 (19 `cd_private` + 3 public) | see function disposition |
| RLS | enabled 35/35, FORCE 0/35 | enabled 35/35, FORCE 35/35 | strengthened |
| Policies | 121 public (+7 storage) | 160 (125 `cd_app` + 35 owner) | `docs/policy-diff.md` |

## Tables and schemas

- Kept: all 35 public tables, same names (including
  `admin_audit_logs`; the `audit_logs` rename was not applied).
- Platform/removed schemas (source table counts): `auth` 27,
  `storage` 10, `realtime` 9, `supabase_migrations` 1, plus
  `extensions`, `graphql`, `graphql_public`, `vault` (0 app tables).
  Replaced respectively by Better Auth (`cd_auth`), Neon Object
  Storage + signed URLs, React Query invalidation/polling, repo
  migrations, and nothing (no GraphQL/vault surface). Their FKs
  (auth 24, storage 6), indexes (auth 108, storage 27, realtime 20,
  supabase_migrations 2), triggers (auth 2, storage 11, realtime 1),
  and policies (storage 7) leave with them and are excluded from the
  public reconciliations above.
- Added schemas: `cd_private` (19 functions, 0 tables), `cd_auth`
  (0 tables in `0002`).

## Columns: 322 = 322, 3 type differences

Identical (table, column) name set, 0 added, 0 removed.
`profiles` is 44 columns in both (the Stage 1.6 "43" count is
superseded; live dump and canonical agree at 44). Nullability
identical on all 322. Type differences, dispositioned:

| Column | Source | Canonical | Disposition |
|---|---|---|---|
| `goals.target` | integer | numeric | widened; import-safe |
| `goals.current` | integer | numeric | widened; import-safe |
| `user_activity_notifications.reference_id` | text | uuid | narrowed; count-only check on source: 12 rows, 0 null, 12 UUID-shaped, 0 non-UUID - import-safe for current data, API must only write UUIDs |

Defaults were not diffed in this stage (NOT VERIFIED, unchanged from
Stage 1.7).

## Foreign keys: 28 = 18 kept + 10 removed

- Kept 18/18 public→public FKs, renamed `*_fkey` → `fk_*`, same
  column and same ON DELETE action on all 18 (15 CASCADE, 3 SET NULL:
  `attendance.class_id`, `subjects.teacher_id`, `tasks.subject_id`).
- Removed 10 public→`auth.users` FKs (identity no longer in the app
  DB): `app_notifications.created_by` (SET NULL) and `user_id` on
  `attendance`, `classes`, `grades`, `profiles`, `subjects`, `tasks`,
  `teachers`, `terms`, `user_roles` (all CASCADE). Columns remain as
  plain UUIDs; account-deletion cascade and referential checks are
  API/import-gate responsibilities (orphan check per table), as
  already recorded in `docs/schema-map.md`. This is the entire
  28 → 18 difference; no public→public FK was dropped or added.

## Indexes: 76 → 111 (was 109 before the G17 defect fix)

By kind - source: 35 PK + 20 unique-non-PK (19 constraints + 1 partial
`profiles_username_unique`) + 21 plain = 76. Canonical after fix:
35 PK + 18 unique-non-PK (17 constraints + 1 partial
`uq_profiles_username`) + 58 plain = 111. (Before fix: 109 =
35 + 16 + 58.)

- Kept same name and definition: 45 (35 PK + 10 plain).
- Renamed, identical definition: 19 (18 unique incl. the partial
  username index, 1 plain `direct_messages` sender index; full list
  below). Two of the 19 are the restored uniques from the defect fix.
- Removed: 12 = 2 duplicate uniques on `profiles`
  (`profiles_user_id_unique`, `profiles_username_key` - same column
  sets as kept `uq_profiles_user_id` / partial `uq_profiles_username`,
  deduplication, no constraint lost) + 2 plain indexes made redundant
  by a kept unique (`idx_classroom_posts_share_slug`,
  `idx_shared_links_token`) + 8 plain query-shape indexes not carried
  over (`idx_attendance_date`, `idx_classes_day`,
  `idx_classroom_posts_scheduled` partial, `idx_dm_created`,
  `idx_dm_receiver` composite → replaced by single-column receiver
  index, `idx_tasks_due_date`, `idx_tasks_is_completed`,
  `idx_activity_notifications_user` composite → replaced by
  `idx_user_activity_notifications_user_id` +
  `idx_user_activity_unread`). Performance-only; re-add if query plans
  demand it.
- Added: 47 plain indexes, all owner/FK/scope support for RLS
  predicates and FK lookups (list below). No added unique index
  beyond the restored source uniques.

Renamed (19):
- `achievements`: `achievements_user_id_achievement_key_key` → `uq_achievements_user_id_achievement_key`
- `class_teachers`: `class_teachers_class_id_teacher_id_key` → `uq_class_teachers_class_id_teacher_id`
- `classroom_posts`: `classroom_posts_share_slug_key` → `uq_classroom_posts_share_slug`
- `direct_messages`: `idx_dm_sender` → `idx_direct_messages_sender_id`
- `import_history`: `import_history_user_id_shared_link_id_key` → `uq_import_history_user_id_shared_link_id`
- `poll_votes`: `poll_votes_poll_id_voter_id_key` → `uq_poll_votes_poll_id_voter_id`
- `polls`: `polls_share_code_key` → `uq_polls_share_code`
- `post_bookmarks`: `post_bookmarks_user_id_post_id_key` → `uq_post_bookmarks_user_id_post_id`
- `post_reactions`: `post_reactions_post_id_user_id_emoji_key` → `uq_post_reactions_post_id_user_id_emoji`
- `profiles`: `profiles_user_id_key` → `uq_profiles_user_id`
- `profiles`: `profiles_username_unique` → `uq_profiles_username`
- `shared_links`: `shared_links_share_code_key` → `uq_shared_links_share_code`
- `shared_links`: `shared_links_token_key` → `uq_shared_links_token`
- `study_room_members`: `study_room_members_room_id_user_id_key` → `uq_study_room_members_room_id_user_id`
- `study_rooms`: `study_rooms_invite_code_key` → `uq_study_rooms_invite_code`
- `subject_teachers`: `subject_teachers_subject_id_teacher_id_key` → `uq_subject_teachers_subject_id_teacher_id`
- `tutor_profiles`: `tutor_profiles_user_id_key` → `uq_tutor_profiles_user_id`
- `user_notification_reads`: `user_notification_reads_user_id_notification_id_key` → `uq_user_notification_reads_user_id_notification_id`
- `user_roles`: `user_roles_user_id_role_key` → `uq_user_roles_user_id_role`

Added (47):
- `achievements` (1): `idx_achievements_user_id`
- `app_notifications` (1): `idx_app_notifications_created_by`
- `attendance` (2): `idx_attendance_class_id`, `idx_attendance_subject_id`
- `campus_events` (1): `idx_campus_events_created_by`
- `class_teachers` (3): `idx_class_teachers_class_id`, `idx_class_teachers_teacher_id`, `idx_class_teachers_user_id`
- `classroom_posts` (2): `idx_classroom_posts_scope`, `idx_classroom_posts_user_id`
- `direct_messages` (1): `idx_direct_messages_receiver_id`
- `expenses` (1): `idx_expenses_user_id`
- `goals` (1): `idx_goals_user_id`
- `import_history` (1): `idx_import_history_user_id`
- `marketplace_listings` (1): `idx_marketplace_listings_user_id`
- `notes` (1): `idx_notes_user_id`
- `poll_votes` (2): `idx_poll_votes_poll_id`, `idx_poll_votes_voter_id`
- `polls` (1): `idx_polls_user_id`
- `post_bookmarks` (2): `idx_post_bookmarks_post_id`, `idx_post_bookmarks_user_id`
- `post_comments` (3): `idx_post_comments_parent_id`, `idx_post_comments_post_id`, `idx_post_comments_user_id`
- `post_reactions` (2): `idx_post_reactions_post_id`, `idx_post_reactions_user_id`
- `profiles` (2): `idx_profiles_scope`, `idx_profiles_user_id`
- `shared_links` (1): `idx_shared_links_user_id`
- `study_room_members` (2): `idx_study_room_members_room_id`, `idx_study_room_members_user_id`
- `study_rooms` (1): `idx_study_rooms_created_by`
- `subject_teachers` (3): `idx_subject_teachers_subject_id`, `idx_subject_teachers_teacher_id`, `idx_subject_teachers_user_id`
- `subjects` (1): `idx_subjects_teacher_id`
- `tasks` (1): `idx_tasks_subject_id`
- `tutor_profiles` (1): `idx_tutor_profiles_user_id`
- `user_activity_notifications` (3): `idx_user_activity_notifications_actor_id`, `idx_user_activity_notifications_user_id`, `idx_user_activity_unread`
- `user_blocks` (3): `idx_user_blocks_active`, `idx_user_blocks_blocked_by`, `idx_user_blocks_user_id`
- `user_notification_reads` (2): `idx_user_notification_reads_notification_id`, `idx_user_notification_reads_user_id`
- `user_roles` (1): `idx_user_roles_user_id`

## Unique and check constraints - defect found and fixed

Source has 19 unique constraints but only 17 distinct column sets
(`profiles.user_id` twice, `profiles.username` as constraint plus
partial index). Canonical as found had 15 constraints + the partial
username index = 16 distinct sets. **Defect: two source uniques were
silently missing** - `tutor_profiles(user_id)` and
`study_rooms(invite_code)` - permitting multiple tutor profiles per
user and duplicate room invite codes. Likewise 3 of 7 source check
constraints were missing: `classroom_posts` semester range,
`post_reactions` emoji allowlist, `profiles` username format.

Fix applied to `db/migrations/0002_canonical.sql` (same guarded,
idempotent style; source data necessarily satisfies source
constraints, so import-safe): added `uq_tutor_profiles_user_id`,
`uq_study_rooms_invite_code`, `ck_classroom_posts_semester`,
`ck_post_reactions_emoji`, `ck_profiles_username_format`.
Result: unique constraints 15 → 17 (all 17 distinct source sets now
kept), check constraints 9 → 12 (7 source kept - 4 already present:
`classes` day, `profiles` semester/start-of-week/primary-color, the
semester check equivalently allowing NULL - + 3 restored; 5 added in
Stage 1.7: `grades` max_score, `marketplace_listings` price,
`poll_votes` option_index, `shared_links` view_count,
`study_rooms` max_members), indexes 109 → 111. Fresh apply, replay,
and 0001-upgrade paths re-verified after the fix. No other canonical
SQL change in this stage.

## Triggers: 18 = 15 kept + 3 removed/replaced

- Kept 15, renamed `trg_*`, functions moved to `cd_private`:
  12 `updated_at` triggers (attendance, classes, classroom_posts,
  goals, grades, notes, post_comments, profiles, subjects, tasks,
  teachers, terms) + 3 share-code/slug generators (classroom_posts
  slug, polls code, shared_links code).
- Removed/replaced 3 notify triggers (`direct_messages.on_new_message`,
  `post_comments.on_new_comment`, `post_reactions.on_new_reaction`):
  replaced by same-transaction API insert via
  `cd_private.create_activity_notification()` (Stage 1.7 decision).
- Platform triggers leaving with their schemas: auth 2
  (`on_auth_user_created`, `on_auth_user_created_add_role` - replaced
  by `cd_private.provision_user()`), storage 11, realtime 1.

## Functions: 42 public source vs 22 canonical (19 + 3)

Extension-owned functions are excluded from both sides (source:
50 in `extensions`; canonical: 36 pgcrypto functions installed in
`public`, which is why a raw canonical public count reads 39 =
36 + 3 wrappers - pgcrypto placement in `public` rather than a
private schema is noted, not changed in this stage). Source platform
functions excluded from the 42: auth 4, storage 24, realtime 15,
extensions 6 non-extension, graphql_public 1, pgbouncer 1 (= 51;
93 non-extension total in source).

Source public 42, dispositioned:
- Trigger functions (10) → replaced by 3 `cd_private` trigger
  functions (`set_updated_at`, `gen_share_code`, `gen_share_slug`)
  plus `provision_user` and `create_activity_notification`:
  `generate_poll_share_code`, `generate_post_share_slug`, `generate_unique_share_code`, `handle_new_user`, `handle_new_user_role`, `handle_updated_at`, `notify_on_new_comment`, `notify_on_new_message`, `notify_on_new_reaction`, `update_updated_at_column`.
- RLS helpers (7) → replaced by `cd_private` helpers
  (`current_user_id`, `ok`, `is_blocked`, `has_role`, `has_any_role`,
  `can_view_post`, `current_faculty`):
  `can_view_classroom_post`, `can_view_post_comments`, `get_user_faculty`, `get_user_role`, `get_user_semester`, `has_role`, `is_user_blocked`.
- RPC/admin/public-read functions (25) → removed as database RPCs;
  behaviour replaced in the API (admin actions, moderation,
  scheduled publish/cleanup, public profile/post reads) or by
  `cd_private` functions (`shared_link_by_token`,
  `shared_link_by_code`, `shared_link_exists`, `public_profile`,
  `public_tutor_profiles`, `poll_vote_counts`, `maintenance_mode`):
  `admin_search_posts`, `block_user`, `cleanup_old_messages`, `demote_from_admin`, `demote_from_cr`, `get_admin_audit_logs`, `get_admin_user_stats`, `get_all_users_for_admin`, `get_public_post_by_slug`, `get_public_profile_achievements`, `get_public_profile_by_username`, `get_public_profiles`, `get_shared_link_by_code`, `get_shared_link_by_token`, `get_user_insight`, `hard_delete_user`, `increment_shared_link_view_count`, `log_admin_action`, `promote_to_admin`, `promote_to_cr`, `publish_scheduled_posts`, `shadow_ban_user`, `soft_delete_user`, `toggle_maintenance_mode`, `unblock_user`.
  Any RPC behaviour not yet reimplemented in the API is a Stage 2
  feature-parity item, not a schema item; this disposition records
  removal from the database surface only.

Canonical 22: `cd_private` 19 = 3 trigger + 16 helpers/API
(`can_view_post`, `create_activity_notification`, `current_faculty`, `current_user_id`, `gen_share_code`, `gen_share_slug`, `has_any_role`, `has_role`, `is_blocked`, `maintenance_mode`, `ok`, `poll_vote_counts`, `provision_user`, `public_profile`, `public_tutor_profiles`, `set_updated_at`, `shared_link_by_code`, `shared_link_by_token`, `shared_link_exists`);
public 3 compatibility wrappers
(`cd_current_user_id`, `cd_is_blocked`, `cd_maintenance_mode`).

## Extensions

Source restored: pg_stat_statements, pgcrypto, plpgsql, uuid-ossp
(in `extensions`); pg_cron/pg_net/supabase_vault unavailable locally
and not reproduced (6 restore errors, all extension availability).
Canonical: pgcrypto + plpgsql only. `gen_random_uuid()` is core
PostgreSQL ≥13; uuid-ossp and pg_stat_statements are not required by
`0002`. Scheduled behaviour (pg_cron) remains replaced by publication
timestamps + at most one daily cron, per schema-map.

## NOT VERIFIED

- Column defaults and policy/function bodies diffed expression-by-
  expression (names, counts, roles, commands, definitions of
  indexes/constraints only).
- RPC behaviour parity in the API for the 25 removed RPC functions.
- Neon/Preview application of the fixed `0002`; real-data import.
