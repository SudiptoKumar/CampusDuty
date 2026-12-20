# Campus Duty - storage contract: Neon Object Storage (Stage 1.6A)

Date: 2026-12-20. Source counts: `docs/evidence/stage-1-6-recovery.md`
(metadata only; file bytes are not in the dump and have not been
collected yet). Decision already taken: Neon Object Storage, private
buckets, authorized delivery. This document is the contract the
implementation must satisfy; nothing here authorizes enabling storage
or collecting files - those remain Karn-approved steps.

## Inventory to migrate (11 objects, 3,016,681 bytes)

| Source bucket | Visibility today | Objects | Bytes | Destination bucket |
|---|---|---:|---:|---|
| avatars | public | 6 | 178,444 | `avatars` (private) |
| classroom-files | public | 5 | 2,838,237 | `classroom-files` (private) |
| database_export_20_12_26 | private | 0 counted at dump time | - | **not migrated** (export artifact; never an app bucket) |
| **Total** | | **11** | **3,016,681** | |

References in data: 5 profiles with `avatar_url`; 1 classroom post
with attachments; tasks/marketplace image references 0. Two
reconciliations are required at collection, counts recorded, nothing
deleted on suspicion:

- 6 avatar objects vs 5 profile references → 1 object is unreferenced
  or referenced from elsewhere. Migrate it anyway, flag it in the
  manifest, delete only on Karn's word.
- 5 classroom-file objects vs 1 post with attachments → the post may
  carry multiple attachments, or some objects are unreferenced.
  Same rule: migrate all 11, flag, never silently drop.

## Platform facts (from Stage 1.6 evaluation)

- Neon Object Storage in AWS Asia Pacific (Singapore), same region as
  the CampusDuty Neon project. S3-style API, presigned URLs,
  path-style addressing.
- Free plan: 5 GB per project; current need 3.0 MB. Egress counts
  toward the project transfer allowance (5 GB/month free) - ample at
  Campus Duty scale, but signed-URL delivery must not be used as a
  public CDN substitute.
- Single region, no CDN. Acceptable at this scale; revisit only if
  classroom-file traffic grows.
- **Buckets branch with the database** - the isolation rule below is
  a direct consequence, not an optional hardening step.

## Branch isolation (hard rule)

- Production files exist **only** on the production branch's buckets;
  Preview holds synthetic files only; the real-data rehearsal branch
  (if Karn approves one) holds its copies only there and its children
  never become Preview.
- Storage credentials are scoped per environment (separate
  Preview/Production endpoint+keys in Vercel env, names only in repo:
  storage endpoint/keys alongside `DATABASE_URL`,
  `AUTH_DATABASE_URL`, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`,
  `APP_ENV`, `APP_ORIGIN`). A Preview deployment must be physically
  unable to read a production object: different branch, different
  credentials, verified by a negative test (Preview credential
  against production bucket = denied) before cutover.
- Branch creation/deletion copies or drops bucket contents with the
  database branch - deleting a branch is a storage deletion and
  follows the same approval rule as deleting data.

## Bucket and key contract

- Exactly 2 destination buckets: `avatars`, `classroom-files`, both
  **private** (no public read, no public listing, no anonymous
  presigned URLs). This is a deliberate tightening: both source
  buckets are public today.
- Object keys are opaque and stable: `avatars/<object-uuid>.<ext>`,
  `classroom-files/<object-uuid>.<ext>`. No user UUID, name, email,
  original filename, or post title in any key (keys leak via logs and
  URLs; ownership lives in the database row, not the key).
- The database stores the **key**, never a URL: `profiles.avatar_url`
  and `classroom_posts.attachments` are rewritten at import from
  source URLs to destination keys via the old→new mapping manifest.
  Any row whose object is missing at collection keeps a null/flagged
  reference and is reported by count - never left pointing at the old
  public Supabase URL after cutover.
- Old→new key mapping + per-object SHA-256 + byte size live in a
  private migration manifest (outside the repo, with the dump);
  committed evidence records counts and pass/fail only.

## Delivery: signed URLs only

- Reads are API-authorized, then short-lived presigned GET URLs:
  TTL 5 minutes for classroom files, 15 minutes for avatars
  (proposed values; Karn may adjust, but TTLs stay minutes, never
  days). No permanent URLs anywhere in API responses, emails, or
  shared-link payloads.
- Authorization before signing mirrors table RLS: an avatar is
  signable only where the owner's profile visibility (`show_*` flags)
  permits that viewer; a classroom file only for viewers who can read
  the parent post (visibility/faculty/semester scope, author,
  moderator). Blocked/soft-deleted viewers get nothing.
- Signed URLs are never cached in localStorage/service-worker cache
  beyond their TTL, never logged with query strings, and are
  re-requested per view (React Query), not persisted client-side.
- Uploads use presigned PUT (or API-proxied upload if size allows)
  issued only after the same authorization checks; the object key is
  server-generated - clients never choose keys.

## Upload validation (server-side, before the object is referenced)

- Type by magic bytes, not by client-supplied MIME or extension:
  - `avatars`: JPEG, PNG, WebP only. SVG rejected (script-bearing).
  - `classroom-files`: JPEG, PNG, WebP, PDF, and plain-text/office
    types only as the classroom feature actually requires - the
    allowlist is enumerated in code and widened only by decision,
    never by accepting `*/*`. Executables, HTML, and SVG rejected.
- Size caps (proposed, pending Karn): avatars ≤ 2 MB (largest current
  avatar averages ~30 KB across 6 objects/178,444 bytes);
  classroom-files ≤ 10 MB (current average ~568 KB across
  5 objects/2,838,237 bytes). Oversize = rejected before signing or
  deleted + unreferenced if detected after upload.
- Content-Disposition: `attachment` for classroom files,
  `inline` only for validated avatar images. Stored Content-Type is
  the server-detected type, never the client's claim.
- Every stored object gets a SHA-256 recorded in the DB/manifest at
  upload/import; a mismatch on read-back verification fails the gate.
- Orphan control: an uploaded object not referenced by a committed
  row within the upload transaction window is swept by the daily job
  (count-logged); referenced objects are deleted only with their
  owning row/account deletion cascade, same transaction discipline
  as the FK cascades in `docs/schema-map.md`.

## Collection and import procedure (when Karn approves)

1. Download the 11 objects via authorized Lovable/Supabase Storage
   access (Karn's account; no public-URL scraping even though the
   buckets are public today - authorized access keeps the audit
   trail clean).
2. Checksum each (SHA-256), record size vs the inventory above:
   recovered count, missing count, byte total must reconcile to
   11 objects / 3,016,681 bytes or every difference is named.
3. Upload to the rehearsal branch buckets under destination keys;
   build the old→new manifest; rewrite references in the rehearsal
   import; verify every reference signs and serves, and that an
   unauthorized viewer cannot obtain a signed URL.
4. Repeat for production at cutover from the same collected bytes
   (no second download unless source changed; re-verify checksums).
5. Source buckets stay untouched until Karn authorizes Supabase
   deletion - they are part of the rollback path
   (`docs/rollback-plan.md`).

## NOT VERIFIED

- File bytes not yet collected; per-object types/sizes beyond bucket
  totals unknown; the 1 unreferenced-looking avatar and the
  classroom-file reference mapping unresolved (above).
- Neon Object Storage not yet enabled on the project; presigned-URL
  behaviour, per-environment credential scoping, and branch-copy
  semantics untested on this project.
- Proposed TTLs and size caps await Karn's confirmation.
