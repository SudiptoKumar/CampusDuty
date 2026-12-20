# Campus Duty - RLS policy diff: code 128 vs live 110 (Stage 1.6A)

Date: 2026-12-20. Counts only; no policy bodies or personal data.
**Update (Stage 1.9 G14, end of file): the 128 vs 110 delta is resolved -
live = 128, zero drift; 110 was a restore artifact. Destination export
160 = 125 `cd_app` + 35 owner, owner policies proven runtime-irrelevant.**
Sources: `docs/schema-reconciliation.md` (migration replay) and
`docs/evidence/stage-1-6-recovery.md` (live dump inventory).

## The two counts

| Count | Public (35 tables) | Storage (`storage.objects`) | Total | Method |
|---|---:|---:|---:|---|
| Code (migration replay) | 121 | 7 | **128** | 142 real `CREATE POLICY` − 14 effective `DROP POLICY` (15 drops, 1 no-op repeat), keyed by (table, exact name) in migration order |
| Live (dump, authoritative) | 106 | 4 | **110** | policies actually restored from the production export |
| Delta | **−15** | **−3** | **−18** | live has 18 fewer policies than the migrations describe |

RLS itself is not in dispute: enabled on 35/35 public tables in both
the replay and the live dump.

## What the delta means - and what it does not

The live dump is authoritative for what production actually enforces
today; the migration replay is authoritative only for what the repo
*intended*. An 18-policy shortfall in live means the two have drifted.
From counts alone, the cause is **NOT VERIFIED**. The candidate
explanations, in the order they must be ruled out:

1. **Migrations not all applied to live.** Lovable Cloud may not have
   applied every repo migration, or applied them in a different order
   (the duplicate `on_auth_user_created` trigger in migrations -
   replaying both would error - is direct evidence that live state
   cannot equal a clean replay).
2. **Dashboard / Lovable-side edits.** Policies created, altered, or
   dropped outside migrations (Supabase dashboard, Lovable AI edits)
   never enter the repo. Storage policies are especially prone to
   this: they are commonly managed in the dashboard, which fits the
   storage delta (7 in code = avatars 4 + classroom-files 3; only 4
   live).
3. **Replay overcount.** A policy dropped under a renamed or
   differently-cased name would survive the (table, exact name) replay
   key while being gone in live. The replay found 0 create collisions
   and exactly 1 no-op drop, so this can explain at most a small part
   of 15 - but it cannot be excluded per-table without names.

What the delta does **not** mean: it does not by itself prove live is
less safe. Fewer policies under default-deny usually means *less*
access (a missing permissive policy denies), but a missing restrictive
or owner-scoping policy replaced by a broader one would mean more.
Counts cannot distinguish these. Nobody may claim "live is fine" or
"live is exposed" from 128 vs 110 alone.

## Required evidence before Stage 1.7 schema generation

Per-table live policy names are not in the redacted inventory, so a
per-table live-vs-code diff cannot be written yet - inventing one
would be fabrication. Before the canonical schema is generated:

1. Export policy **names + table + command + roles only** (no
   expressions needed for the diff, no row data) from the isolated
   recovery cluster: `pg_policies` for `public` and `storage`.
2. Diff against the 128-name replay list; classify each of the 18 as
   never-applied / dropped-outside-migrations / replay artifact.
3. Any live-only policy (in live, not in code) is listed separately -
   the delta is net −18; gross drift could be larger in both
   directions.
4. Record the classified list in this document; the destination
   target below does not change either way, because destination
   policies are written from the authorization spec, not copied from
   either count.

## Destination policy target (per table)

Destination RLS is authored from the Stage 1.6 authorization spec
(default deny, owner-only unless listed, identity from verified
session via transaction-local `app.user_id`, runtime role without
ownership/`BYPASSRLS`), not by porting live or code policies.
One policy per (operation, actor class); moderation/admin access is
folded into the relevant operation's predicate where shown.
Anonymous access has **no** RLS policies: shared-link token/code
reads go through the API only. Storage has **0** destination RLS
policies (private Neon Object Storage buckets + signed URLs, see
`docs/storage-contract.md`).

| Table | Target | Shape |
|---|---:|---|
| achievements | 2 | select own, insert own |
| admin_audit_logs → audit_logs | 2 | admin select, system insert (append-only) |
| app_notifications | 4 | authenticated select active; admin insert/update/delete |
| attendance | 4 | owner CRUD |
| campus_events | 4 | authenticated select; cr/admin insert; admin/creator update/delete |
| class_teachers | 4 | owner CRUD, both-sides ownership on insert/update |
| classes | 4 | owner CRUD |
| classroom_posts | 4 | scoped select (visibility/faculty/semester or own); authenticated insert; owner-or-moderator update/delete |
| direct_messages | 4 | participant select/delete; sender insert; receiver update |
| expenses | 4 | owner CRUD |
| goals | 4 | owner CRUD |
| grades | 4 | owner CRUD |
| import_history | 2 | select own, insert own |
| marketplace_listings | 4 | authenticated select active; seller insert/update/delete own |
| notes | 4 | owner CRUD |
| poll_votes | 2 | insert own vote; select own votes (others see aggregates via API only) |
| polls | 4 | scoped select; owner insert/update/delete |
| post_bookmarks | 3 | select/insert/delete own |
| post_comments | 4 | select on accessible posts; insert own; update own; delete own-or-moderator |
| post_reactions | 3 | select on accessible posts; insert own; delete own |
| profiles | 6 | owner select/insert/update/delete (4) + restricted authenticated projection read (1) + admin read (1) |
| shared_links | 4 | owner CRUD (anonymous token read is API-only, 0 policies) |
| study_room_members | 3 | member select; join insert; leave delete |
| study_rooms | 4 | authenticated select active; creator insert/update/delete |
| subject_teachers | 4 | owner CRUD, both-sides ownership on insert/update |
| subjects | 4 | owner CRUD |
| system_settings | 2 | authenticated select; super_admin update (no runtime insert/delete) |
| tasks | 4 | owner CRUD |
| teachers | 4 | owner CRUD |
| terms | 4 | owner CRUD |
| tutor_profiles | 4 | published-fields select; owner insert/update/delete |
| user_activity_notifications | 3 | recipient select/update; system insert (no direct user insert) |
| user_blocks | 3 | admin select/insert/update (unblock = update; no delete) |
| user_notification_reads | 2 | select own; insert own (mark read) |
| user_roles | 4 | select own (1) + admin insert/update/delete via API (3); provisioning insert is system-side |
| **Total public** | **125** | |
| storage.objects | 0 | replaced by private buckets + API-authorized signed URLs |

Target 125 sits between live 106 and code 121 for public tables, but
that is coincidence, not derivation: the increases over live are
deliberate spec decisions (explicit `profiles` projection + admin
read, explicit admin write policies on `user_roles` instead of
service-role bypass), and every target policy must be proven by the
verification matrix - 8 actors (anonymous, student A, student B, cr,
admin, super_admin, blocked, soft-deleted) × 4 operations × 35
tables = **1,120 classified decisions**, automated where applicable,
plus concurrency isolation and cross-owner FK tests, all on synthetic
fixtures before any real data reaches an app-accessible destination.

## NOT VERIFIED

- Per-table live policy counts/names (evidence step above).
- Cause of each of the 18 missing policies; existence of live-only
  policies.
- Whether live access is broader or narrower than code intends on any
  specific table.
- Poll vote change/withdraw behaviour (target keeps source shape:
  insert + select only).

## Stage 1.9 G14 resolution (2026-12-20) - supersedes the NOT VERIFIED above

Method: isolated local clusters, socket only, stopped and deleted after.
Canonical applied on PostgreSQL 16 (`/usr/lib/postgresql/16/bin`):
fresh `0002_canonical.sql`, replay, and `0001` → `0002` → replay, all OK.
Source dump restored schema-only (`--section=pre-data --section=post-data`,
`--no-owner --no-privileges`, PostgreSQL 18 `pg_restore`; no row data
loaded for the policy inventory) with the Supabase platform roles
pre-created, including `authenticated`. Counts and policy names only;
no expressions or personal data exported. Evidence:
`docs/evidence/stage-1-9-g14-g17.md`.

### Historical 128 vs 110: cause VERIFIED - restore artifact, zero live drift

Live (dump) policies = **128 = 121 public + 7 storage**, identical to the
migration replay: same (schema, table, exact name) set, 128/128,
0 code-only, 0 live-only, per-table delta 0 on all 36 tables
(35 public + `storage.objects`). Replay rechecked: 56 migration files,
142 real `CREATE POLICY` − 14 effective `DROP POLICY` (15 drops,
1 no-op) = 128, 0 create collisions.

The Stage 1.6 count of 110 was the subset that restored without the
`authenticated` role: exactly the **110 policies `TO public`**
(106 public + 4 storage). The 18 "missing" policies are precisely the
18 `TO authenticated` policies (15 public + 3 storage), which failed to
restore in Stage 1.6 (`role "authenticated" missing`, 18 errors) and
restore cleanly once the role exists. Classification of the delta:
**18/18 restore artifact; 0 never-applied, 0 dropped outside
migrations, 0 replay artifact, 0 live-only.** Live access was therefore
never narrower than code on policy count; the earlier candidate
explanations 1-3 are ruled out for policy existence. (Policy
expressions were not diffed; existence/names/roles/commands only.
Source: all 128 PERMISSIVE, 0 RESTRICTIVE; public SELECT 36, INSERT 34,
UPDATE 25, DELETE 26; storage SELECT 2, INSERT 2, UPDATE 1, DELETE 2;
roles `{public}` 110, `{authenticated}` 18.)

Per-table: code = live on every row; the Stage 1.6 restored subset is
the `TO public` column.

| Table | Code | Live (dump) | Stage 1.6 restored (`TO public`) | `TO authenticated` | Live − code |
|---|---:|---:|---:|---:|---:|
| public.achievements | 2 | 2 | 2 | 0 | 0 |
| public.admin_audit_logs | 2 | 2 | 2 | 0 | 0 |
| public.app_notifications | 4 | 4 | 0 | 4 | 0 |
| public.attendance | 4 | 4 | 4 | 0 | 0 |
| public.campus_events | 4 | 4 | 4 | 0 | 0 |
| public.class_teachers | 4 | 4 | 4 | 0 | 0 |
| public.classes | 4 | 4 | 4 | 0 | 0 |
| public.classroom_posts | 4 | 4 | 2 | 2 | 0 |
| public.direct_messages | 4 | 4 | 4 | 0 | 0 |
| public.expenses | 4 | 4 | 4 | 0 | 0 |
| public.goals | 4 | 4 | 4 | 0 | 0 |
| public.grades | 4 | 4 | 4 | 0 | 0 |
| public.import_history | 2 | 2 | 2 | 0 | 0 |
| public.marketplace_listings | 4 | 4 | 4 | 0 | 0 |
| public.notes | 4 | 4 | 4 | 0 | 0 |
| public.poll_votes | 2 | 2 | 2 | 0 | 0 |
| public.polls | 4 | 4 | 4 | 0 | 0 |
| public.post_bookmarks | 3 | 3 | 3 | 0 | 0 |
| public.post_comments | 4 | 4 | 0 | 4 | 0 |
| public.post_reactions | 3 | 3 | 0 | 3 | 0 |
| public.profiles | 4 | 4 | 4 | 0 | 0 |
| public.shared_links | 4 | 4 | 4 | 0 | 0 |
| public.study_room_members | 3 | 3 | 3 | 0 | 0 |
| public.study_rooms | 4 | 4 | 4 | 0 | 0 |
| public.subject_teachers | 4 | 4 | 4 | 0 | 0 |
| public.subjects | 4 | 4 | 4 | 0 | 0 |
| public.system_settings | 2 | 2 | 2 | 0 | 0 |
| public.tasks | 4 | 4 | 4 | 0 | 0 |
| public.teachers | 4 | 4 | 4 | 0 | 0 |
| public.terms | 4 | 4 | 4 | 0 | 0 |
| public.tutor_profiles | 4 | 4 | 4 | 0 | 0 |
| public.user_activity_notifications | 3 | 3 | 3 | 0 | 0 |
| public.user_blocks | 3 | 3 | 3 | 0 | 0 |
| public.user_notification_reads | 2 | 2 | 0 | 2 | 0 |
| public.user_roles | 2 | 2 | 2 | 0 | 0 |
| storage.objects | 7 | 7 | 4 | 3 | 0 |
| **Total** | **128** | **128** | **110** | **18** | **0** |

### Destination export (canonical `pg_policies`, all 35 tables)

Total **160 = 125 `cd_app` + 35 migration-owner**, all PERMISSIVE,
0 RESTRICTIVE. By command × role: `cd_app` SELECT 35, INSERT 34,
UPDATE 29, DELETE 27 (=125); owner ALL 35. No policies `TO public`,
`TO cd_runtime` directly, or `TO cd_auth`; no storage policies.
RLS ENABLE + FORCE 35/35.

| Table | `cd_app` | `cd_app` commands | Owner | Total |
|---|---:|---|---:|---:|
| achievements | 2 | INSERT,SELECT | 1 | 3 |
| admin_audit_logs | 2 | INSERT,SELECT | 1 | 3 |
| app_notifications | 4 | DELETE,INSERT,SELECT,UPDATE | 1 | 5 |
| attendance | 4 | DELETE,INSERT,SELECT,UPDATE | 1 | 5 |
| campus_events | 4 | DELETE,INSERT,SELECT,UPDATE | 1 | 5 |
| class_teachers | 4 | DELETE,INSERT,SELECT,UPDATE | 1 | 5 |
| classes | 4 | DELETE,INSERT,SELECT,UPDATE | 1 | 5 |
| classroom_posts | 4 | DELETE,INSERT,SELECT,UPDATE | 1 | 5 |
| direct_messages | 4 | DELETE,INSERT,SELECT,UPDATE | 1 | 5 |
| expenses | 4 | DELETE,INSERT,SELECT,UPDATE | 1 | 5 |
| goals | 4 | DELETE,INSERT,SELECT,UPDATE | 1 | 5 |
| grades | 4 | DELETE,INSERT,SELECT,UPDATE | 1 | 5 |
| import_history | 2 | INSERT,SELECT | 1 | 3 |
| marketplace_listings | 4 | DELETE,INSERT,SELECT,UPDATE | 1 | 5 |
| notes | 4 | DELETE,INSERT,SELECT,UPDATE | 1 | 5 |
| poll_votes | 2 | INSERT,SELECT | 1 | 3 |
| polls | 4 | DELETE,INSERT,SELECT,UPDATE | 1 | 5 |
| post_bookmarks | 3 | DELETE,INSERT,SELECT | 1 | 4 |
| post_comments | 4 | DELETE,INSERT,SELECT,UPDATE | 1 | 5 |
| post_reactions | 3 | DELETE,INSERT,SELECT | 1 | 4 |
| profiles | 4 | DELETE,INSERT,SELECT,UPDATE | 1 | 5 |
| shared_links | 4 | DELETE,INSERT,SELECT,UPDATE | 1 | 5 |
| study_room_members | 4 | DELETE,INSERT,SELECT,UPDATE | 1 | 5 |
| study_rooms | 4 | DELETE,INSERT,SELECT,UPDATE | 1 | 5 |
| subject_teachers | 4 | DELETE,INSERT,SELECT,UPDATE | 1 | 5 |
| subjects | 4 | DELETE,INSERT,SELECT,UPDATE | 1 | 5 |
| system_settings | 3 | INSERT,SELECT,UPDATE | 1 | 4 |
| tasks | 4 | DELETE,INSERT,SELECT,UPDATE | 1 | 5 |
| teachers | 4 | DELETE,INSERT,SELECT,UPDATE | 1 | 5 |
| terms | 4 | DELETE,INSERT,SELECT,UPDATE | 1 | 5 |
| tutor_profiles | 4 | DELETE,INSERT,SELECT,UPDATE | 1 | 5 |
| user_activity_notifications | 2 | SELECT,UPDATE | 1 | 3 |
| user_blocks | 3 | INSERT,SELECT,UPDATE | 1 | 4 |
| user_notification_reads | 3 | INSERT,SELECT,UPDATE | 1 | 4 |
| user_roles | 4 | DELETE,INSERT,SELECT,UPDATE | 1 | 5 |
| **Total** | **125** | | **35** | **160** |

Variance vs the Stage 1.6 target table above (net 0, total still 125):
profiles target 6 → actual 4, study_room_members target 3 → actual 4, system_settings target 2 → actual 3, user_activity_notifications target 3 → actual 2, user_notification_reads target 2 → actual 3.
`profiles` projection/admin reads are folded into the SELECT policy +
`cd_private.public_profile()` instead of separate policies; the other
four are one-policy shape differences from the target sketch. The
export above, not the sketch, is the destination truth.

### Reconciliation 125 + 35 = 160: owner policies cannot broaden runtime access

- The 35 owner policies are one per table, all named `cd_owner_all`,
  `FOR ALL TO <migration owner>` (the role that ran `0002`; `postgres`
  in the local proof), `USING (true) WITH CHECK (true)`, PERMISSIVE.
  They exist so SECURITY DEFINER helpers and the owner work under
  FORCE RLS.
- PostgreSQL permissive policies are OR-ed **only among policies
  applicable to the current role** (directly or via role membership).
  A policy `TO` a role the session is not a member of is not evaluated
  for that session at all; it cannot widen another role's access.
- Membership proof (local export): `cd_runtime` is a member of
  `cd_app` only; `pg_has_role('cd_runtime', <owner>, 'MEMBER')` = false;
  `cd_auth` is not a member of `cd_app` and holds 0 privileges on
  public tables; `cd_app`/`cd_runtime`/`cd_auth` own 0/35 public
  tables, none has SUPERUSER or BYPASSRLS. So for a `cd_runtime`
  session the applicable set is exactly the 125 `cd_app` policies.
- Live test as `cd_runtime` on synthetic rows (2 profiles, 1 teacher,
  owners A/B): B sees 1 profile (own) and 0 teachers; A sees 1 and 1;
  no `app.user_id` sees 0 profiles; B UPDATE/DELETE of A's profile
  affect 0 rows; B INSERT of a teacher for A fails with an RLS error.
  Owner in the same database sees both profiles.
- Irrelevance test: inside one transaction, dropping `cd_owner_all`
  on `profiles` and `teachers` changed nothing for `cd_runtime` B
  (still 1 profile, 0 teachers), then rolled back. The owner policy
  is provably not part of the runtime decision.
- Residual risk is operational, not structural: whoever holds the
  migration-owner credential bypasses the 125 by design (and owner
  policies must be re-pointed if ownership moves). The runtime
  credential must never be the owner credential; `0002` already
  refuses to run as `cd_app`/`cd_runtime`/`cd_auth`.
