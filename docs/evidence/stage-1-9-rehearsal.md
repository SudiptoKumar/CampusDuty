# Campus Duty - private real-data rehearsal (local isolated)

Date: 2026-12-20. Karn approved private real-data rehearsal.
Local only: no cloud, no push, no deploy, production untouched.
Counts only - no emails, names, UUIDs, hashes, or row data here.

## Method

- Scratch PostgreSQL 18.1 cluster, socket-only, removed after.
- Dump restored into isolated source DB with pg_restore 18.7
  (`--no-owner --no-privileges`). Restore errors: 11, all platform
  only (pg_cron/pg_net/supabase_vault extensions, cron/vault schema).
- Target DB: migrations 0001-0006 applied in order, all exit 0
  (35 public tables, 6 auth tables).
- Import: `db/rehearsal-import.mjs` (reusable for the Neon
  production branch: apply 0001-0006, set SOURCE_DATABASE_URL to a
  restored-dump database and TARGET_DATABASE_URL to the branch
  owner connection; output is counts only; refuses a non-empty
  target). Identities first (same UUID, origin `imported`, bcrypt
  verbatim in credential account), then 35 public tables verbatim
  over the column intersection, FK-ordered; replica mode used
  locally, script falls back to FK order where the owner cannot
  set it (Neon).
- Fidelity fix found by rehearsal: temporal columns transfer as
  text - JS Date truncated microseconds; after the fix all 35
  value checksums match. JSONB arrays serialize as JSON.

## Results - all PASS

| Check | Result |
|---|---|
| Target empty before import | PASS |
| 35 tables, 970 → 970 rows | PASS |
| Per-table counts + PK set equality | PASS |
| Value checksums (common columns), 35/35 | PASS |
| Identities 21, origin imported 21, verified 21, bcrypt credential 21 | PASS |
| Sessions migrated | 0 (by design) |
| Roles 20 (student 14, cr 2, admin 2, super_admin 2), holders 15 | PASS |
| Role-less 6, profile-less 2 | PASS |
| FK orphans (all public FKs) | 0 |
| Role-less provisioning denied 42501, inserts nothing | PASS |
| Storage manifest | avatars 6 objects / 178,444 bytes; classroom-files 5 / 2,838,237; total 11 / 3,016,681 |

Non-zero tables: classes 345, teachers 202, subject_teachers 197,
subjects 113, user_roles 20, profiles 19,
user_activity_notifications 12, import_history 12,
classroom_posts 9, post_reactions 9, class_teachers 6,
direct_messages 6, shared_links 6, notes 5, admin_audit_logs 2,
polls 2, goals 1, poll_votes 1, post_bookmarks 1, tutor_profiles 1,
system_settings 1. Remaining 14 tables empty in source and target.

Column note: only difference is `user_blocks.updated_at` present in
canonical, absent in source (0 rows; canonical addition, no loss).
No source-only columns in any table.

## Bcrypt login proof (synthetic-equivalent)

Real passwords unknown and never tested. Synthetic account created
in target inside a transaction with a known password stored as
bcrypt exactly like imported rows: stored hash is bcrypt, correct
password verifies, wrong password rejected, transaction rolled
back. Imported hashes preserved byte-for-byte (21/21 `$2` format,
value checksums cover account-independent tables; credential
password column copied verbatim by the import).

## NOT VERIFIED / next

- Neon production-branch run of the same script (needs Karn
  production approval; replica-mode fallback path untested on Neon).
- Storage object bytes transfer to Neon Object Storage (manifest
  reconciled; 11 files already collected locally earlier).
- Owner-account live login on Preview/production (Karn phone test).
- Role decision for the 6 role-less accounts (default deny holds).
- Email delivery (Brevo) for verification/reset.
