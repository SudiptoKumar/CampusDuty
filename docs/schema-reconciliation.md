# Campus Duty - schema reconciliation (Supabase → Neon plan)

Date: 2026-12-20. Branch: `feature/neon-foundation` (local only, not
pushed/deployed/applied anywhere). This is the documented plan; the
executable Stage 1 pilot migration is deliberately narrowed to
`profiles` / `subjects` / `tasks` only. Everything below is the
full-schema mapping the later stages must follow.

## Verified source counts (recounted 2026-12-20, method shown)

- Migrations: 56 files in `supabase/migrations/`, applied in filename
  (timestamp) order.
- Tables: 35 distinct `CREATE TABLE` targets after stripping `--` and
  `/* */` comments. Raw grep finds a 36th name, `to`, which is a
  comment false positive ("create table to …"). Each of the 35 is
  created exactly once; no `DROP TABLE`, `DROP COLUMN`, or rename in
  any migration; 51 `ADD COLUMN` occurrences grow tables over time.
- Final columns were cross-checked against
  `src/integrations/supabase/types.ts` (generated types): exactly the
  same 35 tables, column counts in the mapping below. Where types.ts
  and migrations disagree, types.ts is the later snapshot and wins,
  but the difference must be flagged before that table's stage.
- RLS enabled: 35 distinct tables (37 grep lines for
  `ENABLE ROW LEVEL SECURITY`, 2 of which are comments) - every table.
- Policies: 146 lines match `CREATE POLICY`, of which 4 are comments
  (`-- Create policy for …`), so 142 real `CREATE POLICY` statements;
  15 `DROP POLICY` statements.
- Effective policies: applying create/drop in migration order keyed
  by (table, exact policy name): 14 drops remove a live policy, 1
  drop is a no-op repeat (see replacements), 0 creates collide with a
  live name. Result: **128 effective policies = 121 on the 35 public
  tables + 7 on `storage.objects`** (avatars 4, classroom-files 3).
- Functions: 53 `CREATE [OR REPLACE] FUNCTION` occurrences, 42
  distinct names, 9 names redefined (latest definition wins):
  `get_all_users_for_admin` ×3, `get_public_profile_by_username` ×3,
  `get_admin_user_stats`, `get_public_profiles`,
  `get_public_post_by_slug`, `get_user_insight`, `get_user_role`,
  `generate_unique_share_code`, `increment_shared_link_view_count` ×2.
- Triggers: 21 `CREATE TRIGGER` statements (one duplicate, below).
- Enums: 10 (listed below). Storage buckets: 2 (`avatars`,
  `classroom-files`, both created `public = true`).
- Realtime publication tables: `classroom_posts`, `post_comments`,
  `post_reactions`, `direct_messages`, `user_activity_notifications`
  (client also subscribes to `classes`, which no migration adds to
  the publication - NOT VERIFIED whether it ever fired).

## Policy replacements (the 15 drops, in order)

1. `shared_links` "Anyone can view shared links by token" - removed,
   never recreated; public token access moved to RPC
   `get_shared_link_by_token`. Owner-only 4 policies remain.
2. `classroom_posts` "Authenticated users can view posts" →
   "…view published posts" (scheduled-posts migration) →
   "Users can view matching posts" (faculty/semester matching) →
   dropped and recreated with the same name in the last-but-one
   migrations; final 4: view matching, authenticated create,
   owner/admin update, owner/admin delete. Note create widened from
   "CRs and Admins can create posts" (dropped twice as it was
   recreated, then finally replaced by "Authenticated users can
   create posts").
3. `profiles` "Authenticated users can view all profiles" →
   "Users can view any profile for lookup" → both removed, and
   "Users can view own profile" dropped then recreated. Final:
   own-only view/insert/update/delete (4). Public profile reads go
   through `get_public_profile*` RPCs, not RLS.
4. `post_comments` "Authenticated users can view comments" →
   "Users can view comments on accessible posts".
5. `post_reactions` "Authenticated users can view reactions" →
   "Users can view reactions on accessible posts".
6. `user_activity_notifications` "System can insert activity
   notifications" dropped and replaced by "No direct user inserts on
   activity notifications" (inserts only via notify triggers); the
   same drop is repeated in the final migration as a no-op
   (`IF EXISTS`), which is why 15 drops remove only 14 policies.

## Decisions (binding for later stages)

- **Destination name = source name** for all 35 tables, with one
  documented exception: `admin_audit_logs` → `audit_logs`. Justified
  because the table is the general audit trail (admin actions today,
  API actions tomorrow) and the pilot plan already names it
  `audit_logs`; the rename is a pure table rename - columns
  (`id, admin_id, action, target_type, target_id, details, reason,
  created_at`), UUIDs, and rows carry over unchanged, and
  `log_admin_action` / `get_admin_audit_logs` become API endpoints
  writing/reading `audit_logs`. `audit_logs` is **not** in the
  executable pilot (profiles/subjects/tasks only); it lands with the
  admin stage. If Karn prefers keeping `admin_audit_logs`, only the
  name changes - no column or data impact.
- **`terms` is canonical** for academic terms. The pilot draft's
  `semesters` duplicate model is REMOVED - no second term table.
  (`profiles.semester` / `classroom_posts.semester` are plain integer
  fields, not a table, and stay as-is.)
- **`classes` is canonical** for timetable entries. The pilot draft's
  `timetables` duplicate is REMOVED.
- **`departments` and `enrollments` are REMOVED from the pilot**:
  neither exists in the source schema, no feature reads them
  (`faculty_type` enum + `profiles.faculty` cover department), and
  adding unjustified tables was a gate finding. Reintroduce only
  with a feature that needs them and Karn's approval.
- **`announcements` is NOT a source table and must not be created.**
  Verified in code: `src/features/announcements/AnnouncementsPage.tsx`
  is a class-announcement message generator reading
  `classes`/`subjects`/`subject_teachers` via hooks - it never touches
  a notifications table. The notification source tables are
  `app_notifications` (admin broadcasts, read by
  `src/hooks/useAppNotifications.ts`, `NotificationPanel`,
  `WhatsNewPage`, `NotificationDetailPage`),
  `user_notification_reads` (per-user read state), and
  `user_activity_notifications` (personal activity feed,
  `usePersonalNotifications`, realtime). The pilot draft's
  `announcements` table is REMOVED.
- Planned and kept in the full mapping (not in executable pilot):
  `subject_teachers`, `class_teachers`, `user_blocks`,
  `system_settings` - all four are real source tables with live
  features (teacher linking, blocked-user gate, maintenance mode).
- Ownership model in Neon: every `user_id` / `created_by` /
  `sender_id` UUID is preserved verbatim. There is no `auth.users`
  in Neon, so FKs to `auth.users(id)` become plain UUID columns
  (indexed) whose ownership is enforced in the API layer
  (identity from verified session, never from client), optionally
  plus Neon RLS `app.user_id` policies mirroring the effective
  policy list below. Which of API-only vs API+RLS is final is
  NOT VERIFIED until the pilot proves the wiring on a real Neon DB.
- Preserve per table: UUID primary keys (no re-keying), ownership
  columns, nullability, defaults, `created_at`/`updated_at`
  timestamps, unique constraints, and deletion behaviour (FK
  `ON DELETE` actions below). `profiles` keeps **both** `id` (PK)
  and `user_id` (unique, formerly FK to `auth.users`) - do not
  collapse them; code and RPCs use both.

## Source → destination mapping (all 35)

Destination is the same name in Neon unless shown. "Cols" is the
final column count from types.ts. "Policies" is the effective RLS
count after create/drop replay (the API must reproduce exactly this
access shape).

- `achievements` → same · 4 cols · owner `user_id` · 2 policies
  (view/insert own; unique `user_id+achievement_key`)
- `admin_audit_logs` → **`audit_logs`** · 8 cols · `admin_id` ·
  2 policies (admins view, system insert)
- `app_notifications` → same · 7 cols · `created_by` nullable
  (ON DELETE SET NULL) · 4 policies (authenticated view active,
  admins create/update/delete)
- `attendance` → same · 10 cols · `user_id`, `subject_id` CASCADE,
  `class_id` SET NULL · 4 own-only
- `campus_events` → same · 13 cols · `created_by` · 4 (authenticated
  view, admin/CR create, admin/creator update/delete)
- `class_teachers` → same · 5 cols · `user_id` + `class_id`/`teacher_id`
  CASCADE, unique `class_id+teacher_id` · 4 own-only
- `classes` → same (canonical timetable entries) · 12 cols ·
  `user_id`, `subject_id` CASCADE · 4 own-only
- `classroom_posts` → same · 14 cols · `user_id` · 4 (view matching
  faculty/semester or own, authenticated create, owner/admin
  update/delete)
- `direct_messages` → same · 8 cols · `sender_id`/`receiver_id`
  (no FKs in source - plain UUIDs) · 4 (sender/receiver view+delete,
  sender insert, receiver update)
- `expenses` → same · 7 cols · `user_id` · 4 own-only
- `goals` → same · 10 cols · `user_id` · 4 own-only
- `grades` → same · 12 cols · `user_id`, `subject_id`+`term_id`
  CASCADE · 4 own-only
- `import_history` → same · 4 cols · `user_id`, unique
  `user_id+shared_link_id` · 2 (view/insert own)
- `marketplace_listings` → same · 15 cols · `user_id` · 4 (anyone
  view active, own create/update/delete)
- `notes` → same · 9 cols · `user_id` · 4 own-only
- `poll_votes` → same · 5 cols · `voter_id`, `poll_id` CASCADE,
  unique `poll_id+voter_id` · 2 (vote, view votes on own polls)
- `polls` → same · 6 cols · `user_id`, `share_code` unique-ish via
  trigger · 4 (view by share_code, own create/delete/view)
- `post_bookmarks` → same · 4 cols · `user_id`, `post_id` CASCADE,
  unique `user_id+post_id` · 3 (view/insert/delete own)
- `post_comments` → same · 7 cols · `user_id`, `post_id`+`parent_id`
  CASCADE · 4 (view on accessible posts, own add/update/delete)
- `post_reactions` → same · 5 cols · `user_id`, `post_id` CASCADE,
  unique `post_id+user_id+emoji` · 3 (view accessible, add, remove own)
- `profiles` → same · 44 cols · `user_id` unique · 4 own-only
  (public reads via API replacement for `get_public_profile*`)
- `shared_links` → same · 12 cols · `user_id`, `token` + `share_code`
  · 4 own-only (public access via API token/code lookup only)
- `study_room_members` → same · 4 cols · `user_id`, `room_id`
  CASCADE, unique `room_id+user_id` · 3 (members view, join, leave)
- `study_rooms` → same · 9 cols · `created_by` · 4 (authenticated
  view active, creator create/update/delete)
- `subject_teachers` → same · 5 cols · `user_id` +
  `subject_id`/`teacher_id` CASCADE, unique `subject_id+teacher_id`
  · 4 own-only
- `subjects` → same · 9 cols · `user_id`, `teacher_id` SET NULL ·
  4 own-only · **in executable pilot**
- `system_settings` → same · 4 cols · `key` primary key, `value`
  jsonb, `updated_by` · 2 (anyone read, super-admin update;
  `maintenance_mode` key drives the maintenance gate)
- `tasks` → same · 15 cols · `user_id`, `subject_id` SET NULL ·
  4 own-only · **in executable pilot**
- `teachers` → same · 11 cols · `user_id` · 4 own-only
- `terms` → same (canonical; no `semesters`) · 7 cols · `user_id` ·
  4 own-only
- `tutor_profiles` → same · 13 cols · `user_id` · 4 (anyone view
  active, own create/update/delete)
- `user_activity_notifications` → same · 8 cols · recipient
  `user_id`, `actor_id` · 3 (view/update own, no direct inserts)
- `user_blocks` → same · 7 cols · blocked `user_id`, `blocked_by` ·
  3 (admins view/insert/update; no delete policy - unblock is an
  update, preserve that)
- `user_notification_reads` → same · 4 cols · `user_id`,
  `notification_id` CASCADE, unique `user_id+notification_id` ·
  2 (view own, mark read)
- `user_roles` → same · 4 cols · `user_id`, unique `user_id+role` ·
  2 (view own, insert own default role; admin changes via API)

Storage (not tables): buckets `avatars` and `classroom-files` with
7 effective `storage.objects` policies (avatars publicly readable,
own upload/update/delete; classroom files authenticated
upload/read, own delete). Neon has no storage - file storage
replacement is a separate stage decision, NOT VERIFIED here; do not
silently drop the buckets' access rules when it is chosen.

## Enums (10, preserve values exactly)

- `class_type`: lecture, lab, seminar, tutorial
- `recurrence_type`: weekly, biweekly, custom
- `task_type`: homework, exam, assignment, reminder
- `task_priority`: low, medium, high
- `grade_type`: written, oral, project, participation
- `attendance_status`: present, absent, tardy, left_early
- `grading_system`: numeric_10, numeric_20, numeric_100, letter
- `app_role`: student, cr, admin, **super_admin** (added later via
  `ALTER TYPE … ADD VALUE` - easy to miss, types.ts confirms it)
- `faculty_type`: Agriculture, CSE, FBA, Fisheries, ESDM, NFS, LLA
- `submission_status`: pending, submitted, graded (defined; no table
  column in types.ts uses it - port the type or drop only with proof
  no data/code references it; NOT VERIFIED)

## Constraints, defaults, deletion behaviour to preserve

- FK `ON DELETE CASCADE`: all `user_id → auth.users` (becomes
  API-enforced account-deletion cascade in Neon - deleting a user
  must delete the same rows), `classes/grades/attendance/
  subject_teachers.subject_id → subjects`, `grades.term_id → terms`,
  `class_teachers.class_id → classes`, `class_teachers/
  subject_teachers.teacher_id → teachers`, `post_reactions/
  post_comments/post_bookmarks.post_id → classroom_posts`,
  `post_comments.parent_id → post_comments`,
  `user_notification_reads.notification_id → app_notifications`,
  `poll_votes.poll_id → polls`,
  `study_room_members.room_id → study_rooms`.
- FK `ON DELETE SET NULL`: `subjects.teacher_id`,
  `tasks.subject_id`, `attendance.class_id`,
  `app_notifications.created_by`.
- Tables with **no FKs at all** in source (plain UUIDs, integrity is
  app-level today): `direct_messages`, `user_blocks`,
  `admin_audit_logs`, `user_activity_notifications`, `campus_events`,
  `study_rooms`, `marketplace_listings`, `tutor_profiles`, `polls`,
  `expenses`, `notes`, `goals`, `achievements`, `shared_links`,
  `import_history` (check `shared_link_id` before its stage).
  Adding FKs in Neon is an improvement only if existing orphan rows
  are checked first - NOT VERIFIED, no live data was read.
- Defaults/nullability: take from types.ts Insert optionality +
  migration DDL per table at its stage; known traps: `profiles.name`
  default 'Student', `theme` default 'dark', 44 profile columns with
  14 `show_*` privacy booleans (public-profile API must honour every
  one), jsonb columns (`shared_links.data`, `tasks.subtasks`/
  `attachments`, `classroom_posts.attachments`, `polls.options`,
  `profiles.skills`/`social_links`, `system_settings.value`,
  `audit_logs.details`) and text arrays (`classroom_posts.tags`,
  `marketplace_listings.image_urls`, `tutor_profiles.subjects`)
  carry over as jsonb/text[] unchanged.
- Timestamps: `created_at`/`updated_at` default `now()`; `updated_at`
  maintained by trigger on profiles, teachers, terms, subjects,
  classes, tasks, grades, attendance, goals, classroom_posts,
  post_comments, notes. Other tables have no `updated_at` trigger -
  preserve, don't invent.
- Soft-delete/shadow-ban flags live on `profiles`
  (`is_soft_deleted`, `is_shadow_banned`); blocked state is
  `user_blocks` rows with `is_active`/`expires_at`. Preserve both
  mechanisms; they are not interchangeable.

## Functions / RPCs - disposition (42 distinct)

Client calls 25 distinct `.rpc(...)` names from `src/`; one of them,
`admin_update_user_profile`, has **no definition** in migrations or
types.ts (0 matches) - that admin edit path is broken against this
schema snapshot or defined outside migrations; NOT VERIFIED, must be
resolved in the admin stage, not silently recreated.

- **Port as DB trigger (or API equivalent in same transaction):**
  `handle_updated_at` + `update_updated_at_column` (duplicate-purpose
  pair - keep ONE `updated_at` trigger function in Neon),
  `generate_unique_share_code` (shared_links insert),
  `generate_poll_share_code` (polls insert),
  `generate_post_share_slug` (classroom_posts insert),
  `notify_on_new_message`, `notify_on_new_reaction`,
  `notify_on_new_comment` (insert into
  `user_activity_notifications`; if moved to API, the insert must be
  in the same transaction as the message/reaction/comment).
- **Replace in API (auth provisioning):** `handle_new_user` +
  `handle_new_user_role` - see duplicate-trigger resolution below.
- **Replace in API (authorization helpers, drop as RPC):**
  `has_role`, `get_user_role`, `get_user_faculty`,
  `get_user_semester`, `can_view_classroom_post`,
  `can_view_post_comments`, `is_user_blocked`. These exist to serve
  RLS; the API does the same checks server-side from the verified
  session. `is_user_blocked` also feeds the blocked-page gate.
- **Replace in API (public/unauthenticated reads - preserve the
  privacy filtering exactly):** `get_public_profiles`,
  `get_public_profile_by_username`,
  `get_public_profile_achievements`, `get_public_post_by_slug`,
  `get_shared_link_by_token`, `get_shared_link_by_code`,
  `increment_shared_link_view_count` (atomic increment in API).
- **Replace in API (admin endpoints + `audit_logs` write):**
  `get_all_users_for_admin`, `get_admin_user_stats`,
  `get_user_insight`, `admin_search_posts`, `get_admin_audit_logs`,
  `log_admin_action`, `block_user`, `unblock_user`,
  `shadow_ban_user`, `soft_delete_user`, `hard_delete_user`,
  `toggle_maintenance_mode`, `promote_to_cr`, `demote_from_cr`,
  `promote_to_admin`, `demote_from_admin`. `hard_delete_user` must
  also delete the auth-provider identity and cascade the same rows
  `auth.users` deletion cascaded - provider choice NOT VERIFIED.
- **Replace with scheduled job:** `publish_scheduled_posts`,
  `cleanup_old_messages` (see edge functions below).
- **Drop:** nothing outright except the duplicate
  `update_updated_at_column`/`handle_updated_at` twin and the
  RLS-helper RPC surface once API checks replace them. Every other
  function has a live caller or trigger.

## Triggers (21 statements) and the duplicate resolution

- `set_*_updated_at` / `update_*_updated_at`: 12 triggers (tables
  listed above) → port with the single surviving function.
- `set_share_code_on_insert` (shared_links), `set_poll_share_code`
  (polls), `generate_post_slug` (classroom_posts) → port.
- `on_new_message` (direct_messages), `on_new_reaction`
  (post_reactions), `on_new_comment` (post_comments) → port or
  same-transaction API insert.
- **Duplicate `on_auth_user_created`:** defined twice on `auth.users`
  (`20260123124448…` and again `20260125075736…`, the second file
  contains only that `CREATE TRIGGER`, no `DROP TRIGGER` before it -
  replaying both against one database would error on the duplicate
  name, so the live database's actual state is NOT VERIFIED from
  migrations alone). Plus `on_auth_user_created_add_role`
  (`handle_new_user_role`, inserts default `student` role,
  `ON CONFLICT DO NOTHING`).
  **Resolution in plan:** Neon has no `auth.users`, so there is no
  auth trigger at all. Provisioning is one API transaction on first
  verified sign-in: insert `profiles` row (the `handle_new_user`
  behaviour, preserving the auth UUID as `profiles.user_id`) and
  insert `user_roles (user_id, 'student')` `ON CONFLICT DO NOTHING`
  (the role-trigger behaviour). Idempotent, single place, no
  duplicate. The executable pilot does not implement provisioning
  beyond the `profiles` table shape.

## Edge functions (2)

- `supabase/functions/publish-scheduled-posts/index.ts`: Deno
  function, cron-secret or service-role bearer required (anon
  rejected), calls RPC `publish_scheduled_posts()` which sets
  `is_published = true` where `scheduled_at <= now()` and not yet
  published, returns count.
- `supabase/functions/cleanup-messages/index.ts`: Deno function,
  cron-secret bearer required, calls RPC `cleanup_old_messages()`
  which deletes `direct_messages` older than 7 days, returns
  deleted count. **This is a data-deletion behaviour users may not
  expect - preserve or change only as Karn's explicit decision.**
- Schedule: one migration enables `pg_cron` + `pg_net` extensions
  but **no migration contains `cron.schedule(...)`** - the actual
  invocation schedule (Supabase dashboard cron / external caller)
  is NOT VERIFIED from the repo. Disposition: replace both with one
  scheduled API job (e.g. Vercel Cron hitting an authenticated
  endpoint, or Neon pg_cron) in the classroom/marketplace stages;
  keep the secret-header check, never expose unauthenticated.
  Until then, scheduled posts publishing and 7-day message cleanup
  must be listed as at-risk behaviours in cutover, not assumed.

## NOT VERIFIED

- Live Supabase schema/data vs migrations+types.ts (no account or
  production access used); orphan rows in no-FK tables; actual
  `on_auth_user_created` state; `admin_update_user_profile`
  definition; edge-function schedules; `classes` realtime;
  `submission_status` usage; storage replacement; auth provider for
  Neon (identity source for `user_id` UUIDs); API-only vs API+RLS
  enforcement on Neon.
- Pilot (`profiles`/`subjects`/`tasks`) proves only those three
  tables; the other 32 mappings above are plan, not built.
