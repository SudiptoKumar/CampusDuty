# Campus Duty - restore errors classified (Stage 1.6A)

Date: 2026-12-20. Source: `docs/evidence/stage-1-6-recovery.md`.
The private export (`campusduty_261220.backup`, 7,248,328 bytes,
PostgreSQL custom dump format 1.16, source PostgreSQL 17.6) was
inspected with pg_restore 18.7: **1,169 TOC entries, 85 TABLE DATA
entries**, and restored into an isolated local PostgreSQL 18.7
cluster (socket only, no network) with `--no-owner --no-privileges`.
The dump itself is private and was not opened for this document;
classification below uses the recorded error counts only.

**29 restore errors, all expected Supabase-platform objects. Zero
errors in public, auth, or storage data** - all 35 public tables
(970 rows), auth identities (21 users), and storage metadata
(3 buckets, 11 objects) restored.

## Classification (29 = 18 + 4 + 1 + 6)

| # | Error class | Count | Severity | Data loss | Destination disposition |
|---|---|---:|---|---|---|
| 1 | Role `authenticated` does not exist | 18 | Expected / benign | None | Not reproduced. Supabase grants/policies reference its built-in roles (`anon`, `authenticated`, `service_role`); the local cluster has none of them, and `--no-privileges` intentionally skips ownership/ACL restoration. Destination uses Neon roles `cd_runtime` (app, RLS-bound, no BYPASSRLS) and `cd_auth` (auth schema only), with identity from the verified session via transaction-local `app.user_id` - no `authenticated` role is created or needed. |
| 2 | Schema `cron` does not exist | 2 | Expected / benign | Job definitions only | pg_cron job rows live in the `cron` schema and did not restore, so the exact source schedules are NOT VERIFIED. Known behaviour from code audit: `cleanup-messages` (deletes direct messages older than 7 days) and `publish-scheduled-posts`. Destination: publication timestamps + at most one daily cron through an authenticated endpoint; the 7-day message deletion is a user-visible behaviour that changes only on Karn's explicit decision. |
| 3 | Objects depending on `cron` schema (job/function references) | 2 | Expected / benign | None beyond #2 | Same disposition as #2. Recorded as "2+2" in the inventory: 2 schema errors + 2 dependent-object errors. No app table, function in `public`, or row depends on them. |
| 4 | Table `vault.secrets` does not exist | 1 | Expected / benign - by design | None (desirable) | Supabase Vault contents must never migrate into the app database. Destination secrets live in Vercel environment variables and Neon credentials only; `DIRECT_URL` stays out of Vercel permanently. No vault schema is reproduced. |
| 5 | Extension `supabase_vault` unavailable | 2* | Expected / benign | None | Platform extension backing #4. Not reproduced. |
| 6 | Extension `pg_net` unavailable | 2* | Expected / benign | None | Supabase HTTP-from-SQL extension (used by platform cron/webhook plumbing). Destination makes outbound calls from Vercel Functions, never from SQL. Not reproduced. |
| 7 | Extension `pg_cron` unavailable | 2* | Expected / benign | None beyond #2 | Scheduling moves out of the database (see #2). Not reproduced; Neon-side scheduling, if ever needed, is a separate decision. |

\* Extensions total 6 errors across the 3 named extensions
(`supabase_vault`, `pg_net`, `pg_cron`) per the inventory; the
2-per-extension split (create + dependent object/comment) is inferred
from the total, not separately recorded - marked inferred, not
verified. The class total (6) and grand total (29) are recorded
counts.

## What restored cleanly (the part that matters)

- 85 TABLE DATA entries across 9 schemas (auth, extensions, graphql,
  graphql_public, public, realtime, storage, supabase_migrations,
  vault); all public/auth/storage data restored.
- 35/35 public tables, 970 rows, RLS enabled 35/35, 110 policies
  (106 public + 4 storage), 42 public functions, 18 public triggers,
  10 enums, 28 public FKs, 76 public indexes.
- Extensions restored: pg_stat_statements 1.12, pgcrypto 1.4,
  plpgsql 1.0, uuid-ossp 1.1.
- Auth: 21 users, 21 email identities, 21/21 bcrypt password hashes.
- Storage metadata: 3 buckets, 11 objects, 3,016,681 bytes
  (file bytes are not in the dump - see `docs/storage-contract.md`).

## Consequences for later stages

1. **No error requires a re-export.** A second dump would hit the same
   29 platform errors in any non-Supabase PostgreSQL; they are a
   property of the platform objects, not of export quality.
2. **Cron schedules remain NOT VERIFIED** (#2/#3/#7). Before cutover,
   either read the job definitions from the live Lovable/Supabase
   dashboard (names + schedules only) or accept the code-audit
   behaviour list as the replacement spec. Do not guess schedules.
3. **Policy drift is separate from restore errors.** The 18
   `authenticated`-role errors are ACL/grant failures under
   `--no-privileges`, not missing policies: 110 policies restored and
   were counted. The code-128 vs live-110 policy delta is analysed in
   `docs/policy-diff.md` and is not explained by these errors.
4. **Recovery cluster hygiene:** the local cluster is ephemeral
   scratch, socket-only, never network-exposed; delete it after
   Stage 1.7 schema generation. The dump is never committed and never
   included in evidence ZIPs; a second encrypted copy and retention
   period remain Karn decisions.
5. **Destination restore test:** the canonical Neon schema must be
   proven by restoring a synthetic fixture dump into a throwaway
   branch with **0 errors** - the destination has no platform objects,
   so any error there is a real defect, unlike the 29 above.

## NOT VERIFIED

- Exact per-extension error split within the 6 (inferred 2+2+2).
- Cron job names/schedules in live (schema did not restore).
- Whether any of the 18 role errors touched a `public` object beyond
  grants - counts say platform objects only; object-level list was
  not recorded in the redacted inventory.
