# Campus Duty Stage 1.1 evidence v2 (gate conditional rejection round)

Date 2026-12-20, branch feature/neon-foundation, local only.
No push/deploy/production/account/credentials. .env values never printed.

## A Inventory reconciled
Routes 37 incl wildcard, feature folders 23 (tools 67 files), tables 35,
policies 146 CREATE lines (142 real + 4 comments) - 15 DROP = 128 effective
(121 public + 7 storage). Full register incl Notes/Exam/Tools/Marketplace/
Notifications/Import/Settings/Recordings/What's New/Public/Maintenance/
Error: docs/evidence/stage-0-baseline.md.

## B Schema
docs/schema-reconciliation.md: all 35 tables mapped, admin_audit_logs ->
audit_logs (plan only), terms canonical (semesters removed), classes
canonical (timetables removed), departments/enrollments removed,
subject_teachers/class_teachers/user_blocks/system_settings planned,
app_notifications != announcements (no announcements table; page is a
class-message generator), functions/triggers/RPC/RLS/edge functions
inventoried, duplicate on_auth_user_created resolved as single API
provisioning transaction. Executable pilot narrowed to
profiles/subjects/tasks in db/migrations/0001_stage1_foundation.sql,
source columns/defaults/enums preserved (faculty enum corrected to
source values, semester check, primary_color check, recurrence_rule,
submission_status). subjects.teacher_id FK deferred until teachers stage.

## C Neon RLS (code/SQL, NOT VERIFIED live)
cd_app NOLOGIN NOBYPASSRLS, no ownership, limited grants, FORCE RLS,
explicit policies, cd_current_user_id() transaction-local setting,
missing identity denies, blocked (shadow-banned/soft-deleted) denied on
subjects/tasks, task subject must be own. API login role creation is a
Neon console step by Karn. Real-DB test db/tests/rls-pilot.test.mjs
(A own, B read/update/delete denied, assign other's subject denied,
missing identity, concurrent A/B, DDL escalation denied, blocked,
retry) - run: DATABASE_URL=<app> ADMIN_DATABASE_URL=<admin> node
db/tests/rls-pilot.test.mjs . Currently exits NOT VERIFIED (no Neon).

## D PWA private caching P0 fixed
vite.config.ts: Supabase + /api NetworkOnly, private runtime caches
removed, cleanupOutdatedCaches. Built sw.js: 0 private cache names.
src/lib/clearUserState.ts clears user storage + legacy private caches
on logout and account switch (AuthProvider). Unit test A->logout->B
passes. Physical PWA NOT VERIFIED.

## E Env contract
Frontend VITE_SUPABASE_URL + VITE_SUPABASE_PUBLISHABLE_KEY (code-checked;
PROJECT_ID not read, removed). Server DATABASE_URL, SUPABASE_URL,
SUPABASE_PUBLISHABLE_KEY (ANON_KEY fallback), APP_ENV, APP_ORIGIN;
DIRECT_URL migration-only documented. No service-role for JWT.

## F API security
JWT issuer/audience/expiry/UUID local checks + Supabase verification,
blocked/role logic, profile allowlist, 16KB body limit, in-memory rate
limit (per-instance honest limit), invalid JSON sentinel, methods 405,
cross-user subject check, sanitized DB errors, log redaction, private
no-store headers, api/[...path] JSON 404. Tests: 23 total pass.
Routing local: /login + /profile SPA 200 (vite preview), /api unknown
JSON 404 unit-tested. Vercel routing NOT VERIFIED: exact command
`npx vercel dev` then curl /login /profile /api/health /api/nonexistent.

## G Design
design-audit expanded (arbitrary values, HSL/RGB/inline colour,
radius/shadow, Lucide-only, icon sizes 16/20/24, 44px heuristic,
accessible-name heuristic, contrast gating). New: 18 files 0 violations,
contrast 16/16 PASS both themes (tokens fixed). Legacy 374 files counts
in docs/evidence/design-remediation-register.md, zero new.
Zoom restriction removed. Google Fonts CDN removed, system fallback;
self-host NOT VERIFIED. Math.random accent -> PALETTE[0] Login/Signup/
Import. Liquid CDN inline script removed. Screenshots
evidence/stage-1-1/: login-after-393/1280, foundation-light/dark-393
(viewed login 393 + foundation dark). Focus after 2 tabs = email input.
Reduced-motion emulated true.

## H CSP
vercel.json CSP: default/script self, no unsafe-eval, style
self+unsafe-inline (legacy inline styles, documented), img self/data/
blob/https, connect self + *.supabase.co https/wss, frame-ancestors
none, object none, base-uri self, form-action self. Local built-app
test with CSP header injected: login 393+1280, 0 violations after
liquid fix (1 before, fixed).

## I Secret scan
docs/evidence/secret-scan.md: 12 commits, 539 blobs, 1 anon JWT in
historical .env (publishable), 0 service-role/postgres/private keys.

## Verification numbers (2026-12-20 local)
- typecheck exit 0; tests 4 files 23 pass; design-audit new 18 files 0,
  contrast 16/16 PASS; ESLint new/touched 0; full ESLint 192 problems
  (141 errors, 51 warnings) vs baseline 193 - zero new, 1 fixed.
- build exit 0 (16.08s, precache 168); bundle grep DATABASE_URL/
  neondatabase/service_role = 0 files; sw.js private cache names 0.
- npm audit NOT VERIFIED: registry policy 403 in this environment.
  Exact command: npm audit

## NOT VERIFIED
Live Neon RLS/API (needs Karn Neon dev project + DATABASE_URL in
Vercel, never chat), physical phone/PWA, Lighthouse, WCAG manual pass,
Vercel routing/CSP on deployed preview, npm audit, self-hosted font,
authenticated screens, edge-function schedules, live Supabase schema
vs migrations.

## Verdict
Stage 1.1 local scope complete pending only Neon dev DB (plus Karn
phone test + gate judgement). No production change made.
