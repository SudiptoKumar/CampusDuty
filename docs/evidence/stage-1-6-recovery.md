# Stage 1.6 - Recovery inventory (redacted)

Date: 2026-12-20. Karn approved self-hosted Better Auth + Neon Object Storage.
No custom domain available; auth-email evaluation assumes no domain.
This document contains counts and structure only. No row contents, emails,
names, password hashes, tokens, or personal data. The source dump is private,
never committed, never in evidence ZIPs.

## Archive

- File: `campusduty_261220.backup` (private local export, Lovable Cloud)
- Size: 7,248,328 bytes (6.9 MiB)
- SHA-256: `195f2f3eb7f89052e429f49d8febca8267ca9dcb4c933723f62ceabcc766bf76`
- Format: PostgreSQL custom dump, format 1.16, zstd-compressed,
  source PostgreSQL 17.6, dumped with pg_dump 18.7.
- Inspection: pg_restore 18.7 (PGDG) `-l` = 1,169 TOC entries,
  85 TABLE DATA entries. Restored into an isolated local PostgreSQL 18.7
  cluster (socket only, no network) with `--no-owner --no-privileges`.
- Restore errors: 29, all expected Supabase-platform objects:
  role `authenticated` missing (18), `cron` schema missing (2+2),
  `vault.secrets` missing (1), extensions `supabase_vault`, `pg_net`,
  `pg_cron` unavailable (6). All public/auth/storage data restored.
- Dump access review: export was obtained through Karn's authenticated
  Lovable account (Database → Export data), saved to a private storage
  bucket, downloaded once. Not publicly accessible. A second encrypted
  copy and retention period remain Karn decisions.
- Local recovery cluster is ephemeral scratch; delete after Stage 1.7
  schema generation. It must never be network-exposed.

## Schemas, extensions, objects

- Schemas (9): auth, extensions, graphql, graphql_public, public,
  realtime, storage, supabase_migrations, vault.
- Extensions restored: pg_stat_statements 1.12, pgcrypto 1.4,
  plpgsql 1.0, uuid-ossp 1.1. In dump but unavailable locally:
  pg_cron, pg_net, supabase_vault (Supabase platform; do not reproduce).
- Public tables: 35. Auth tables: 27. Storage tables: 10.
- Public functions: 42. Public triggers: 18 (information_schema;
  TOC TRIGGER entries 38 including auth/storage).
- Public enum types (10): app_role, attendance_status, class_type,
  faculty_type, grade_type, grading_system, recurrence_type,
  submission_status, task_priority, task_type.
- Foreign keys (public): 28. Indexes (public): 76.
- RLS enabled: 35/35 public tables.
- Policies restored: 110 total = 106 public + 4 storage.
  (Earlier source-code count 121 public + 7 storage counted migration
  history; the live dump is authoritative: 106 + 4.)
- Realtime publication tables (5): classroom_posts, direct_messages,
  post_comments, post_reactions, user_activity_notifications.
  Replacement: React Query invalidation/polling per gate plan.
- Scheduled jobs: pg_cron present in source (cleanup-messages,
  publish-scheduled-posts behaviour known from code audit); job rows
  live in the `cron` schema, which did not restore locally.
  Behaviour replacement: publication timestamps + daily cron max.

## Row counts - all 35 public tables (total 970)

| Table | Rows | Table | Rows |
|---|---:|---|---:|
| achievements | 0 | poll_votes | 1 |
| admin_audit_logs | 2 | polls | 2 |
| app_notifications | 0 | post_bookmarks | 1 |
| attendance | 0 | post_comments | 0 |
| campus_events | 0 | post_reactions | 9 |
| class_teachers | 6 | profiles | 19 |
| classes | 345 | shared_links | 6 |
| classroom_posts | 9 | study_room_members | 0 |
| direct_messages | 6 | study_rooms | 0 |
| expenses | 0 | subject_teachers | 197 |
| goals | 1 | subjects | 113 |
| grades | 0 | system_settings | 1 |
| import_history | 12 | tasks | 0 |
| marketplace_listings | 0 | teachers | 202 |
| notes | 5 | terms | 0 |
| | | tutor_profiles | 1 |
| | | user_activity_notifications | 12 |
| | | user_blocks | 0 |
| | | user_notification_reads | 0 |
| | | user_roles | 20 |

13 tables are empty. Real data is concentrated in classes (345),
teachers (202), subject_teachers (197), subjects (113).

## Auth reconciliation (21 users vs 19 profiles)

- auth.users: 21. auth.identities: 21, all provider `email`.
  No OAuth-only accounts. Anonymous: 0.
- Users without profile: 2. Orphan profiles: 0.
  Duplicate profile user_id groups: 0.
- Duplicate normalized-email groups: 0. Email null: 0.
- Email verified: 21/21. Unverified: 0.
- Deleted: 0. Currently banned: 0. MFA factors: 0.
- Password hashes present: 21/21, all bcrypt (`$2…`), other formats: 0.
  Existing-password preservation via Better Auth custom bcrypt
  verification is therefore viable for every account.
- Sessions in dump: 57, refresh tokens: 104 - all invalidated at
  cutover, fresh login required (never migrated).
- user_roles: 20 rows = student 14, cr 2, admin 2, super_admin 2.
  Roles without auth user: 0. One auth user has no role row;
  two auth users have no profile (overlap to reconcile at import,
  no silent deletion/merging).
- Profiles: shadow-banned 0, soft-deleted 0, setup completed 19/19.
- The 2 profile-less users: import identity, create profile on first
  login via provisioning (same as new signup), preserve UUID/email/hash.

## Pilot 5-table conflicts (source vs Stage 1 pilot)

1. `profiles` - source has separate `id` + `user_id` and 43 columns;
   pilot matches column set. Canonical schema keeps source columns,
   privacy `show_*` defaults reviewed per-field before import.
2. `subjects` - source matches pilot (teacher_id FK to teachers
   restored in canonical schema).
3. `tasks` - source matches pilot; 0 rows, attachments/recurrence/
   subtasks/submission_status preserved as columns.
4. `user_blocks` - CONFLICT: source has `is_active` and no unique
   user_id (history allowed), no `updated_at`; pilot made user_id
   UNIQUE and omitted `is_active`. Canonical schema must follow
   source: multiple rows, `is_active`, blocked check =
   active AND (expires_at IS NULL OR expires_at > now()).
   Source rows: 0, so no history is lost either way.
5. `system_settings` - source has extra `updated_by`; 1 row
   (`maintenance_mode`). Pilot value format `{"enabled": false}`
   must be checked against source value shape at import; canonical
   format is the object form, converted explicitly if needed.

Decision (gate): rebuild canonical schema in isolation from recovered
structure, import through explicit mappings. Never restore the dump
over the Preview-connected stage1-foundation branch; Preview stays
synthetic. Real-data rehearsal needs Karn's explicit approval and an
isolated branch whose children never become Preview.

## Storage inventory (metadata only; file bytes not in dump)

- Buckets: 3 - `avatars` (public), `classroom-files` (public),
  `database_export_20_12_26` (private; created by this export itself).
- Objects: 11 total = avatars 6, classroom-files 5, export bucket 0
  counted at dump time. Total bytes: 3,016,681
  (avatars 178,444; classroom-files 2,838,237).
- References: profiles with avatar_url 5; classroom_posts with
  attachments 1; tasks/marketplace image references 0.
- Collection still required: download 11 objects via authorized
  Lovable/Supabase Storage access, checksum each, record
  recovered vs missing, keep old→new key mapping. Both source buckets
  are public today; destination is private-by-default with authorized
  delivery (avatars only where profile visibility permits).

## Migration mapping (summary)

- Identity: auth.users → Better Auth user (same UUID, email,
  emailVerified=true for all 21, created/updated preserved);
  encrypted_password → credential account with legacy bcrypt marker.
  auth.identities email rows map to the same credential account.
  Sessions/refresh tokens/one-time tokens: not migrated.
- App data: 35 public tables → canonical Neon tables, PKs and
  timestamps preserved, import in FK order (profiles/teachers/terms
  before subjects/classes/grades/attendance; user_roles after users).
- Roles: user_roles preserved as-is (student/cr/admin/super_admin);
  no browser-controlled role assignment.
- Not reproduced: auth/storage/realtime/vault/graphql schemas,
  pg_cron/pg_net/supabase_vault, Supabase RLS helper functions
  (replaced by transaction-local `app.user_id`).
- Reconciliation gate per table: source count = destination count,
  FK orphan check 0, checksum sample, zero unexplained differences.

## 35-table authorization spec (destination RLS)

Actors: anonymous, student A, student B, cr, admin, super_admin,
blocked, soft-deleted. Default deny; owner-only unless listed.
Runtime role has no ownership, no BYPASSRLS; identity only from
verified session, set transaction-locally.

- Owner-only CRUD: attendance, classes, expenses, goals, grades,
  notes, subjects, tasks, teachers, terms, achievements,
  import_history, post_bookmarks, study_rooms (+members by owner),
  tutor_profiles (own row; public read of published fields only).
- profiles: owner full; other students read restricted public
  projection only (show_* flags enforced server-side); admin read.
- Relationship rows (class_teachers, subject_teachers): owner of
  both sides required on insert/update.
- classroom_posts, polls, poll_votes, post_comments, post_reactions:
  authenticated read per visibility/faculty/semester scope; author
  write/delete own; cr/admin moderation; poll vote privacy
  (own vote readable, aggregates only for others).
- direct_messages: sender/receiver only, no admin read by default.
- campus_events, app_notifications: authenticated read of active/
  published; admin/cr write.
- marketplace_listings: authenticated read of active; seller write own.
- shared_links: owner CRUD; anonymous read only via valid share
  token/code, scoped to link payload, expiry enforced.
- notifications (user_activity_notifications,
  user_notification_reads): recipient only.
- user_roles, user_blocks, admin_audit_logs, system_settings:
  no direct student access; admin/super_admin via API only;
  audit log append-only, no update/delete for runtime.
- Blocked/soft-deleted: denied everywhere except own profile read
  and auth/session endpoints returning blocked state.
- Verification matrix: 8 actors × 4 operations × 35 tables =
  1,120 classified decisions, automated where applicable, plus
  concurrency isolation and cross-owner FK tests. No real data in an
  app-accessible destination until this passes on synthetic fixtures.

## Better Auth synthetic migration plan

- Self-hosted Better Auth in Vercel Functions, Neon PostgreSQL,
  isolated auth schema, `cd_auth` role (auth tables only);
  app runtime (`cd_runtime`) has zero access to hashes/sessions.
- Database-backed sessions, HttpOnly Secure SameSite cookies,
  CSRF/trusted origins, no tokens in localStorage/SW cache,
  session-cookie cache disabled initially.
- Legacy password: custom verify with bcrypt against imported hash;
  new passwords hashed with Better Auth default (scrypt); upgrade
  hash on first successful legacy login (tested mechanism).
- Synthetic proof before real import: create fixture users with
  bcrypt hashes at Supabase cost factor, import preserving UUIDs,
  prove existing-password login, wrong-password rejection, hash
  upgrade, signup, verification, reset, logout invalidation,
  blocked rejection, A→logout→B browser isolation offline.
- Env (names only, separate Preview/Production): DATABASE_URL,
  AUTH_DATABASE_URL, BETTER_AUTH_SECRET, BETTER_AUTH_URL, APP_ENV,
  APP_ORIGIN, email provider key/from, storage endpoint/keys.
  DIRECT_URL stays out of Vercel permanently.

## Neon Object Storage evaluation

- Available in AWS Asia Pacific (Singapore), same region as the
  CampusDuty project. Free plan: 5 GB per project; current need
  3.0 MB. S3-style API, presigned URLs, path-style addressing.
- Single region, no CDN; egress counts toward project transfer
  allowance (5 GB/month free). Fine at Campus Duty scale.
- Buckets branch with the database - strict branch isolation:
  production files only on production branch, Preview synthetic
  files only; storage credentials scoped per environment.
- Verdict: adopt. Private buckets `avatars`, `classroom-files`;
  stable object keys in DB, short-lived signed URLs for delivery,
  image type/size validation on upload.

## Auth email without a domain (Karn: no custom domain)

No domain purchase required. Compared free options:

- **Brevo (recommended primary):** free forever, 300 emails/day,
  transactional included, API + SMTP. Single-sender verification by
  email link, no DNS needed. Catch: a free-mail (Gmail) sender is
  rewritten to an `@brevosend.com` From address (SPF/DKIM aligned to
  Brevo's domain, so deliverability holds; Reply-To can be Karn's
  address), "Sent with Brevo" footer on free plan, account approval
  + phone verification before first send, inactive accounts deleted
  after 4 months. 300/day is far above Campus Duty auth volume.
- **Mailjet (backup):** free 6,000/month, 200/day, single sender
  address validated by activation email, no DNS. Catch: Mailjet
  logo on free emails; From on gmail.com fails DMARC alignment
  (no SPF/DKIM for the From domain), higher spam risk than Brevo's
  rewritten sender.
- **Gmail SMTP (fallback only):** 500 recipients/day rolling,
  app password + 2-Step Verification, best raw deliverability
  (Google SPF/DKIM). Catch: consumer account not meant for app
  transactional mail; quota lockout blocks the mailbox owner too;
  abuse controls can suspend the account; no bounce webhooks/logs.
  If ever used, a dedicated Gmail account, never Karn's main one.
- **SMTP2GO:** free 1,000/month, 200/day, 25/hour without verified
  domain, single-sender verification exists - but signup rejects
  free-mail addresses and requires an own-domain email. Excluded.
- **Resend:** free 3,000/month, 100/day, but without a verified
  domain the `onboarding@resend.dev` test sender can only email
  the account owner. Not usable for production auth. Excluded.
- **Neon Auth managed email:** shared sender `auth@mail.myneon.app`
  is development/testing only, rate-limited, verification codes
  only (no links); production requires own SMTP anyway, and gate
  chose self-hosted Better Auth. Excluded as primary.

Recommendation: Brevo single-sender as production auth email now;
keep the sender behind one env-configured module so a future domain
(if Karn ever gets one) swaps From + SPF/DKIM without code changes.
Required behaviours regardless of provider: verification + resend,
forgot/reset with single-use expiring links, anti-enumeration
generic responses, per-account/per-origin rate limits, session
revocation after reset, inbox + spam-folder test to real authorized
inboxes before cutover. Deliverability limit to state honestly:
without an own domain, From identity is provider-branded and
reputation is shared; acceptable at this scale, not equivalent to
domain-authenticated mail.

## NOT VERIFIED / next

- Storage file bytes not yet collected (11 objects, 3.0 MB).
- Cron job rows not inspected (cron schema did not restore).
- Brevo account approval/deliverability not tested (no account yet).
- Neon Object Storage not enabled on the project yet.
- Real-data rehearsal, auth backend implementation, Preview push:
  each needs Karn's explicit authorization. Production cutover and
  Supabase deletion: NOT authorized.
