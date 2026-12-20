# Campus Duty - rollback plan: Supabase → Neon cutover (Stage 1.6A)

Date: 2026-12-20. Scope: how to undo each stage of the migration if
it fails, and the point after which rollback stops being free.
Counts/structure only. **Production cutover and Supabase deletion are
NOT authorized** by this document or by Stage 1.6A; each needs Karn's
explicit approval at the time.

## Governing principles

1. **Supabase (Lovable Cloud) is the source of truth until the
   cutover gate passes.** Nothing in Stages 1.6-1.7 writes to,
   deletes from, or reconfigures the source. Rollback before cutover
   therefore means "stop and discard the destination work" - the
   live app never noticed.
2. **Every destination artifact is disposable until cutover:** Neon
   branches, rehearsal imports, collected storage copies, Preview
   deployments. Deleting them is the rollback, and it needs no
   downtime.
3. **The only irreversible acts are named and gated:** (a) pointing
   production traffic at Neon/Better Auth, (b) accepting writes that
   exist only in Neon, (c) deleting the Supabase project/buckets,
   (d) deleting the private dump/manifests. (c) and (d) happen last,
   separately, on Karn's word, after a retention period he sets.
4. **No silent divergence.** Once Neon accepts production writes,
   rolling back to Supabase would lose those writes unless they are
   reverse-migrated. The plan therefore treats "first production
   write on Neon" as the point of no free return and puts the
   heaviest verification before it, not after.

## Stage-by-stage rollback

### Stage 1.6/1.6A - recovery + docs (current)

- State: private dump held locally (7,248,328 bytes, SHA-256 recorded
  in the evidence doc), isolated local recovery cluster, these docs.
- Rollback: delete the local cluster; keep or delete the dump per
  Karn's retention decision. Production untouched. Cost: zero.
- Note: the export bucket `database_export_20_12_26` in source
  storage is an artifact of the export; removing it is source-side
  housekeeping for Karn, not part of migration rollback.

### Stage 1.7 - canonical schema generation (synthetic only)

- State: schema + RLS (125 target policies, `docs/policy-diff.md`)
  built and proven on synthetic fixtures; 1,120-decision matrix;
  Better Auth synthetic proof (bcrypt legacy login, hash upgrade,
  A→logout→B isolation). Preview stays synthetic.
- Rollback: drop the branch/schema, revert the migration files.
  Production and Preview data unaffected. Cost: zero.
- Gate to proceed: matrix green, synthetic auth proof green,
  `profiles` 43-vs-44 column diff resolved, policy-name diff
  (128 vs 110) classified.

### Real-data rehearsal (Karn-approved, isolated branch)

- State: 21 identities, 970 rows, 11 storage objects imported into an
  isolated Neon branch whose children never become Preview;
  reconciliation gates from `docs/account-reconciliation.md` and
  `docs/storage-contract.md` run against real counts.
- Rollback: delete the rehearsal branch (database + branched buckets
  together) and the collected file copies if Karn wishes; the dump
  and manifest remain the recovery source. Production untouched;
  users saw nothing. Cost: zero, plus re-running rehearsal later.
- Hard rule: rehearsal data must never be copied into Preview or
  production branches by branch-promotion shortcuts; production
  import is a fresh import from the dump/manifest at cutover, so a
  rehearsal mistake cannot contaminate production.

### Preview push (Karn-approved)

- State: `feature/neon-foundation` pushed, Preview deployment on
  synthetic data with per-environment credentials.
- Rollback: revert the Preview deployment / delete the Preview
  branch; production deployment and Supabase untouched. Cost: zero.
- Negative test required here: Preview storage/DB credentials cannot
  reach production branch objects (see storage contract).

### Production cutover (Karn-approved, scheduled window)

Sequence, with the rollback at each step:

1. **Freeze writes** (maintenance mode - `system_settings`
   `maintenance_mode` already exists for this) or accept a named
   delta window. *Rollback: unfreeze; nothing else has changed.*
2. **Final export + import** into the production Neon branch:
   identities (21), rows (970 at last count - recount at freeze),
   storage objects (11, checksums vs manifest), reference rewrite.
   Run every reconciliation gate. *Rollback: discard the production
   branch import, unfreeze Supabase. Users saw maintenance only.*
3. **Flip production env** (Vercel Production variables to Neon /
   Better Auth / Neon Object Storage; previous values recorded
   privately for instant revert) and deploy. Sessions from Supabase
   are invalid by design (57 sessions / 104 refresh tokens never
   migrated); users log in fresh with existing passwords.
   *Rollback: revert env + redeploy previous build, unfreeze
   Supabase. Valid only until step 4.*
4. **First production write on Neon - point of no free return.**
   From here, rollback to Supabase requires reverse-migrating every
   Neon-only write (new/changed rows, new storage objects, password
   hash upgrades, new signups) or accepting their loss. Neither is
   improvised: if a post-cutover failure forces this, stop writes
   (maintenance mode on Neon), export the Neon delta by table with
   counts, and get Karn's decision before any reverse import.
   Password hashes upgraded to scrypt cannot be turned back into
   bcrypt - affected users would need a password reset on the old
   system, which is another reason step 3's verification window
   (smoke tests with Karn's own account, read paths, one controlled
   write) happens before general traffic is invited back.
5. **Soak period** (length Karn sets; days, not hours): Supabase
   project, buckets, dump, and manifests retained untouched;
   monitoring on auth success rate, RLS denials, signed-URL
   failures, cron job. *Rollback during soak: as step 4 - possible,
   costly, Karn-decided.*
6. **Decommission (separate Karn approval):** delete Supabase
   project/buckets, then dump/manifests after the retention period.
   After this, rollback is restore-from-backup only (Neon branch
   snapshots / point-in-time restore within the Neon plan's window -
   exact retention NOT VERIFIED until the project configuration is
   checked) and the Supabase era is unrecoverable by design.

## Failure triggers (stop / roll back, do not push through)

- Any reconciliation count mismatch (users ≠ 21, profiles ≠ 19 at
  import, rows ≠ frozen recount, objects ≠ 11 or checksum mismatch).
- Legacy bcrypt login failing for any synthetic fixture, or hash
  upgrade corrupting a credential.
- Any cell of the 1,120-decision RLS matrix failing, especially
  cross-student reads, blocked-account access, or anonymous access
  beyond shared-link token scope.
- Signed URL obtainable by an unauthorized viewer, or Preview
  credentials reaching production objects.
- Auth email (Brevo single-sender) failing inbox/spam tests to real
  authorized inboxes - verification/reset must work before cutover,
  not after.
- Scheduled-posts / message-cleanup behaviour undefined at cutover
  (cron schedules still NOT VERIFIED - see `docs/restore-errors.md`).

## What is kept, where, until when

| Artifact | Location | Kept until |
|---|---|---|
| Private dump (7,248,328 bytes) | Karn-approved private storage, never repo/evidence ZIP | Karn retention decision post-soak |
| Old→new key manifest + checksums | With the dump, private | Same |
| Local recovery cluster | Local scratch, socket-only | Deleted after Stage 1.7 |
| Supabase project + 2 app buckets | Lovable Cloud, untouched | Decommission approval (step 6) |
| Previous Vercel Production env values | Recorded privately at flip | End of soak |
| Rehearsal branch + copies | Isolated Neon branch | Deleted after rehearsal verdict |

## NOT VERIFIED

- Neon point-in-time restore / branch snapshot retention on the
  actual project plan.
- Brevo account approval and deliverability (no account yet).
- Cron schedules in live source; exact freeze-window length the
  final export/import needs (measure at rehearsal: 970 rows and
  3.0 MB should be minutes, but that is an estimate, not a promise).
- Whether Lovable Cloud permits keeping the source project read-only
  during soak without cost or auto-deletion.
