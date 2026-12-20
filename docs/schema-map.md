# Campus Duty - schema map (Stage 1.6A)

Date: 2026-12-20. Source of truth for counts:
`docs/evidence/stage-1-6-recovery.md` (redacted recovery inventory of
the private Lovable Cloud export; dump never opened for this document,
counts only). Companion: `docs/schema-reconciliation.md` (migration
replay), `docs/policy-diff.md`, `docs/account-reconciliation.md`,
`docs/storage-contract.md`, `docs/rollback-plan.md`.

Rules for every table below: destination name = source name (one
exception, `admin_audit_logs` → `audit_logs`, see Admin), UUID primary
keys and timestamps preserved verbatim, no re-keying, import in FK
order, per-table gate = source count = destination count, FK orphan
check 0, checksum sample, zero unexplained differences. Default deny;
identity only from the verified session, set transaction-locally as
`app.user_id`; runtime role has no ownership and no `BYPASSRLS`.
Blocked / soft-deleted accounts are denied everywhere except own
profile read and auth/session endpoints returning blocked state.

Totals: **35 public tables, 970 rows, 13 empty tables.** Data is
concentrated in `classes` (345), `teachers` (202),
`subject_teachers` (197), `subjects` (113). RLS was enabled on 35/35
source tables and stays enabled on 35/35 destination tables.

## Classification (35 tables)

### Personal - owner-only student data (14 tables, 698 rows)

Owner-only CRUD unless noted. No other student, and no admin read by
default, for this class.

| Table | Rows | Owner column | Notes |
|---|---:|---|---|
| achievements | 0 | user_id | select/insert own; unique user_id+achievement_key |
| attendance | 0 | user_id | subject_id CASCADE, class_id SET NULL |
| classes | 345 | user_id | canonical timetable entries; subject_id CASCADE |
| expenses | 0 | user_id | no FKs in source |
| goals | 1 | user_id | no FKs in source |
| grades | 0 | user_id | subject_id + term_id CASCADE |
| import_history | 12 | user_id | select/insert own; unique user_id+shared_link_id |
| notes | 5 | user_id | no FKs in source |
| post_bookmarks | 1 | user_id | post_id CASCADE; unique user_id+post_id; no update |
| profiles | 19 | user_id (unique) | separate `id` PK + `user_id`; see Identity below |
| subjects | 113 | user_id | teacher_id SET NULL; Stage 1 pilot table |
| tasks | 0 | user_id | subject_id SET NULL; attachments/recurrence/subtasks columns preserved; pilot table |
| teachers | 202 | user_id | per-student teacher records, not a shared directory |
| terms | 0 | user_id | canonical academic terms; no `semesters` table |

`profiles` is the one personal table with a cross-user read path:
owner full access, other students read a restricted public projection
only (`show_*` privacy flags enforced server-side, never by shipping
the full row to the browser), admin read via API. Column-count
discrepancy to resolve before import: recovery inventory says 43
columns, migration/types replay says 44 - canonical schema follows
the recovered live structure; the differing column must be named in
the Stage 1.7 schema generation diff, not silently dropped.

### Relationship - links between people/records (4 tables, 209 rows)

| Table | Rows | Parties | Notes |
|---|---:|---|---|
| class_teachers | 6 | user_id + class_id/teacher_id | both CASCADE; unique class_id+teacher_id; insert/update requires owning both sides |
| subject_teachers | 197 | user_id + subject_id/teacher_id | both CASCADE; unique subject_id+teacher_id; owning both sides required |
| direct_messages | 6 | sender_id / receiver_id | plain UUIDs, no FKs in source; sender/receiver only, no admin read by default |
| study_room_members | 0 | user_id + room_id | room_id CASCADE; unique room_id+user_id |

### Classroom - shared class activity (6 tables, 21 rows)

Authenticated read per visibility / faculty / semester scope; author
writes/deletes own rows; cr/admin moderation.

| Table | Rows | Notes |
|---|---:|---|
| classroom_posts | 9 | realtime in source → React Query invalidation/polling; 1 post carries attachments (see storage contract) |
| polls | 2 | share_code via trigger (ported) |
| poll_votes | 1 | poll_id CASCADE; unique poll_id+voter_id; own vote readable, aggregates only for others |
| post_comments | 0 | post_id + parent_id CASCADE; read only on accessible posts |
| post_reactions | 9 | post_id CASCADE; unique post_id+user_id+emoji |
| study_rooms | 0 | created_by; authenticated read of active rooms, creator writes |

### Discovery - findable / shareable content (4 tables, 7 rows)

| Table | Rows | Notes |
|---|---:|---|
| campus_events | 0 | authenticated read of active/published; admin/cr write |
| marketplace_listings | 0 | authenticated read of active; seller writes own |
| shared_links | 6 | owner CRUD; anonymous read only via valid share token/code through the API, scoped to the link payload, expiry enforced; no anonymous RLS policy |
| tutor_profiles | 1 | own row write; public read of published fields only |

### Notification (3 tables, 12 rows)

Recipient-only. Inserts are system/trigger/API-side, never direct
student inserts.

| Table | Rows | Notes |
|---|---:|---|
| app_notifications | 0 | authenticated read of active; admin write; created_by SET NULL |
| user_activity_notifications | 12 | recipient user_id + actor_id; realtime in source → polling/invalidation |
| user_notification_reads | 0 | notification_id CASCADE; unique user_id+notification_id |

### Admin (4 tables, 23 rows)

No direct student access; admin/super_admin via API only.

| Table | Rows | Notes |
|---|---:|---|
| admin_audit_logs → `audit_logs` | 2 | rename decided in schema-reconciliation (general audit trail); columns/UUIDs/rows unchanged; append-only, no update/delete for runtime |
| system_settings | 1 | key PK, jsonb value, `updated_by` present in source; the 1 row is `maintenance_mode`; value shape (`{"enabled": false}` object form) verified at import, converted explicitly if needed |
| user_blocks | 0 | canonical form follows source: `is_active`, multiple rows per user allowed (history), no `updated_at`; blocked = active AND (expires_at IS NULL OR expires_at > now()); unblock is an update, never a delete |
| user_roles | 20 | student 14, cr 2, admin 2, super_admin 2; unique user_id+role; no browser-controlled role assignment |

Row check: 698 + 209 + 21 + 7 + 12 + 23 = **970**. Table check:
14 + 4 + 6 + 4 + 3 + 4 = **35**.

## Identity / auth tables - disposition

Source: `auth` schema, 27 tables (names beyond those below are not in
the redacted inventory and are NOT VERIFIED here; none are reproduced
as-is). Destination: self-hosted Better Auth in Vercel Functions on
Neon, isolated auth schema, `cd_auth` role (auth tables only); app
runtime `cd_runtime` has zero access to hashes/sessions.

| Source | Count | Disposition |
|---|---:|---|
| auth.users | 21 | → Better Auth user, same UUID, email preserved, emailVerified=true for all 21, created/updated preserved |
| auth.identities | 21, all provider `email` | → same credential account; no OAuth-only accounts exist |
| encrypted_password | 21/21 bcrypt | → credential account with legacy bcrypt marker; custom verify, hash upgraded to Better Auth default (scrypt) on first successful legacy login |
| sessions | 57 | **not migrated** - invalidated at cutover, fresh login required |
| refresh tokens | 104 | **not migrated** - invalidated at cutover |
| one-time tokens | not counted | **not migrated** |
| MFA factors | 0 | nothing to migrate |
| remaining auth tables | balance of 27 | not reproduced; Better Auth owns its own schema |

Account-level reconciliation (21 users vs 19 profiles vs 20 role
rows): `docs/account-reconciliation.md`.

## Storage tables - disposition

Source: `storage` schema, 10 tables, 3 buckets, 11 objects,
3,016,681 bytes. Destination: Neon Object Storage, private buckets,
no storage schema and no storage RLS policies reproduced; access is
API-authorized signed URLs only. Full contract:
`docs/storage-contract.md`. The export bucket
`database_export_20_12_26` (private, created by the export itself,
0 objects counted at dump time) is **not migrated** and must never
become an app bucket.

## Other schemas / platform objects - disposition

| Source | Disposition |
|---|---|
| realtime schema + publication (5 tables: classroom_posts, direct_messages, post_comments, post_reactions, user_activity_notifications) | not reproduced; React Query invalidation/polling |
| vault schema / vault.secrets | not reproduced; secrets live in Vercel env / Neon credentials, never in the app DB |
| graphql, graphql_public | not reproduced; no GraphQL surface in destination |
| extensions schema | not reproduced as a schema |
| supabase_migrations | not reproduced; destination migrations are the repo `db/migrations/` chain |
| pg_cron / pg_net / supabase_vault extensions | not reproduced (see `docs/restore-errors.md`); scheduled behaviour replaced by publication timestamps + at most one daily cron |
| public functions (42), triggers (18 public) | per schema-reconciliation disposition: port triggers, replace RPCs in API, drop RLS helpers; Supabase RLS helper functions replaced by transaction-local `app.user_id` |
| public enums (10) | preserved with exact values: app_role, attendance_status, class_type, faculty_type, grade_type, grading_system, recurrence_type, submission_status, task_priority, task_type |
| public FKs (28), indexes (76) | preserved; FKs to auth.users become plain indexed UUID columns enforced by API + RLS (account-deletion cascade must delete the same rows) |

Extensions restored locally and available in destination:
pg_stat_statements, pgcrypto, plpgsql, uuid-ossp.

## Import order (FK-safe)

1. Better Auth users/credential accounts (21) - identity first.
2. profiles (19), user_roles (20), teachers (202), terms (0).
3. subjects (113), classes (345), subject_teachers (197),
   class_teachers (6), grades (0), attendance (0), tasks (0).
4. Classroom/discovery/notification/admin tables in FK order
   (classroom_posts before post_comments/post_reactions/
   post_bookmarks; polls before poll_votes; study_rooms before
   study_room_members; app_notifications before
   user_notification_reads).
5. Storage objects (11) + reference rewrite (see storage contract).

Never restore the dump over the Preview-connected
`stage1-foundation` branch; Preview stays synthetic. Real-data
rehearsal needs Karn's explicit approval and an isolated branch whose
children never become Preview.

## NOT VERIFIED

- `profiles` 43 vs 44 columns (above) - resolve in Stage 1.7 diff.
- Names/structure of auth/storage tables beyond those counted here.
- Cron job rows (cron schema did not restore); scheduled-posts and
  7-day message-cleanup behaviours are known from code audit only.
- Orphan rows in no-FK tables (direct_messages, user_blocks,
  admin_audit_logs, user_activity_notifications, campus_events,
  study_rooms, marketplace_listings, tutor_profiles, polls, expenses,
  notes, goals, achievements, shared_links, import_history) - orphan
  check is a per-table import gate, not yet run on real data.
