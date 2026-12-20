# Campus Duty - account reconciliation plan: 21 users / 19 profiles (Stage 1.6A, G16 update Stage 1.9)

Date: 2026-12-20. Counts only - **no emails, names, UUIDs, or hashes
in this document or any committed file.** Sources:
`docs/evidence/stage-1-6-recovery.md` and the Stage 1.9 G16
counts-only queries in `docs/evidence/stage-1-9-g16-auth.md`.
Destination identity: self-hosted Better Auth on Neon (see
`docs/schema-map.md`).

## Recorded counts (G16 verified)

| Fact | Count |
|---|---:|
| auth.users | 21 |
| auth.identities (all provider `email`, no OAuth-only, 0 anonymous) | 21 |
| Email verified | 21/21 |
| Email null / duplicate normalized-email groups | 0 / 0 |
| Password hashes present, all bcrypt | 21/21 |
| Deleted / currently banned / MFA factors | 0 / 0 / 0 |
| profiles | 19 (setup completed 19/19, shadow-banned 0, soft-deleted 0) |
| Users without a profile | **2** |
| Orphan profiles (profile without auth user) | 0 |
| Duplicate profile user_id groups | 0 |
| user_roles rows | 20 = student 14 + cr 2 + admin 2 + super_admin 2 |
| Distinct role holders | **15** (not 20 - rows are not holders) |
| Multiple-role accounts | **4** (exactly 1 role: 11; exactly 2: 3; 3+: 1) |
| Elevated distinct (cr/admin/super_admin) | **4** |
| Admin/super_admin distinct | **2** |
| Elevated also holding student / without student | 3 / 1 |
| Roles without auth user | 0 |
| Auth users without a role row | **6** (not 1) |
| Sessions / refresh tokens in dump | 57 / 104 - never migrated |

Correction to the Stage 1.6 arithmetic: 20 role rows do not mean 20
role holders. Four accounts hold multiple roles, so only 15 distinct
users hold any role and **6 users are role-less**. The earlier
"1 role-less user, assign default student" plan is withdrawn.

## Overlap partition (G16 verified, sums to 21)

| Category | Count |
|---|---:|
| Complete (profile + at least one role) | 15 |
| Profile only, role-less | 4 |
| Profile-less only (has a role) | 0 |
| Neither profile nor role | 2 |
| **Total** | **21** |

Both profile-less users are also role-less, both are email-verified,
and neither is banned or deleted. All 6 role-less users are verified,
none banned or deleted. Cause of the missing profiles/roles is NOT
VERIFIED; these are real, verified, password-bearing accounts: they
are imported, never deleted or merged.

## Reconciliation plan (import-time, in order)

1. **Import all 21 identities first.** Better Auth user per
   auth.users row: same UUID, email preserved, `emailVerified=true`
   (21/21 verified in source), created/updated preserved; credential
   account per identity with the bcrypt hash behind a legacy marker.
   Existing passwords keep working via custom bcrypt verification;
   hash upgrades to Better Auth default (scrypt) on first successful
   legacy login. No password reset is forced on anyone. The import
   itself assigns **no role and creates no profile**
   (`api/_lib/identity-import.ts` classification only).
2. **Import 19 profiles and 20 role rows verbatim** (UUIDs,
   timestamps, `show_*` privacy flags, role values unchanged,
   including the 4 multi-role accounts). `profiles.user_id` and
   `user_roles.user_id` must each resolve to an imported user -
   orphan count 0 verified by G16 query, re-verified at import.
3. **Role-less 6: default deny, owner decision required.** No
   auto-student at import, provisioning, or first login - the
   previous default-student step is removed. These identities can
   authenticate but hold no role: the API refuses app access with
   `403 role_pending` (`api/_lib/access.ts`, `api/_lib/db.ts`), and
   `cd_private.provision_user` raises `role_pending` (42501) instead
   of creating a profile. A role is granted only by an explicit
   owner/admin decision, recorded in `admin_audit_logs` (action,
   target, reason; the audit row carries the target UUID the audit
   trail already carries - no personal data in committed docs). If
   the owner decides some or all 6 should be students, that grant is
   a deliberate audited action per account, never a migration
   default. Until then the destination stays at 20 role rows /
   15 holders / 6 pending.
4. **Profile-less 2: provision only after verified auth +
   eligibility.** Both are role-less, so neither is eligible at
   import: no fabricated profile, no first-login provisioning. After
   the owner grants a role (step 3) and the user next authenticates
   with a verified session, the standard provisioning transaction
   (`provision_user`, grant flag false) creates the profile bound to
   the preserved UUID and routes them to setup. A profile-less
   identity that already held a role would be eligible immediately
   after verified auth; in this data that count is 0.
5. **New signups are distinguished, never conflated with imports.**
   A proven new signup - verified auth row created strictly after
   `IDENTITY_IMPORT_CUTOVER_AT`, set by the owner at import time -
   receives the default `student` role at provisioning
   (`provision_user(..., grant_default_student=true)`, asserted
   server-side only). Imported rows keep pre-cutover `created_at`,
   so they can never take this path; unset/unparsable cutover fails
   closed to default deny.
6. **Sessions invalidated.** All 57 sessions and 104 refresh tokens
   die at cutover; every user logs in fresh with their existing
   password. This is communicated as a one-time re-login, not a
   password reset.
7. **Blocked/soft-deleted state:** 0 banned, 0 shadow-banned,
   0 soft-deleted, `user_blocks` 0 rows - nothing to carry over, but
   the destination checks (blocked = active `user_blocks` row) pass
   synthetic live tests before cutover (Stage 1.9 evidence).

## Verification gates (counts in, counts out)

Run on the isolated rehearsal branch (Karn-approved, never Preview)
and again at cutover; every line must match exactly or stop:

- [ ] Destination users = 21; credential accounts = 21; verified = 21.
- [ ] Destination profiles = 19 at import (the other 2 appear only
      via post-grant verified provisioning, never by import
      fabrication or auto-student).
- [ ] Destination role rows = 20 at import, distribution student 14 /
      cr 2 / admin 2 / super_admin 2, distinct holders 15,
      multi-role 4, elevated distinct 4, admin/super distinct 2,
      pending role decision 6. Any later change is an audited owner
      grant, counted separately.
- [ ] Orphans: profiles without user = 0; roles without user = 0;
      duplicate user_id groups = 0; duplicate email groups = 0;
      duplicate (user_id, role) pairs = 0.
- [ ] Role-less imported identity: login authenticates, API answers
      `role_pending`, provisioning inserts neither profile nor role
      (synthetic fixture first, Stage 1.9 live script).
- [ ] Legacy login proof per account class on synthetic fixtures
      first (bcrypt verify, wrong-password rejection, hash upgrade),
      then a Karn-approved spot check that does not expose hashes.
- [ ] A→logout→B browser isolation, blocked-account rejection,
      post-grant profile provisioning - synthetic fixtures.
- [ ] No personal data in any committed evidence: counts, table
      names, and pass/fail only. Any per-account worksheet (if Karn
      wants one) stays private, outside the repo, and is deleted
      after cutover.

## Explicitly not done

- No account deletion, merging, or email rewriting for the 6
  role-less / 2 profile-less accounts.
- No auto-student or any automatic role assignment for imported
  identities, at any stage.
- No forced password reset (bcrypt preservation makes it unnecessary;
  reset remains available via the auth-email flow).
- No migration of sessions, refresh tokens, or one-time tokens.
- No role elevation beyond verbatim import; elevated distinct stays 4
  unless the owner grants otherwise with audit.

## NOT VERIFIED

- Why the 2 profiles and 6 role assignments are missing (trigger vs
  deletion vs abandonment).
- Whether the 2 profile-less accounts have app data rows
  (classes/tasks/etc. under their UUIDs) - count-only check required
  at rehearsal; if they do, provisioning must preserve access to
  those rows, which the preserved UUID already guarantees.
- The owner's role decision for the 6 pending accounts.
