# Campus Duty Stage 1.2 evidence (gate G01-G13)

Date 2026-12-20, branch feature/neon-foundation, local only.
No push/deploy/production/account/credentials. No secret values printed.
Stage 1 acceptance HOLD, Stage 2A HOLD until gate + live Neon.

Karn decisions recorded: accent = original green; Neon region
Singapore approved for dev (and eventual residency per his tap).
Neon account/project creation remains Karn's step; not done here.

## Accent (Karn decision)
Original green derived from source: #22C55E (PALETTE green, named
"Green" in AddTaskForm, 13 uses). Token only, no hardcoded colours:
- Light --cd-accent #15803d (original darkened for WCAG: white text
  5.02:1, on background 4.81:1; exact #22C55E with white is 2.28:1 FAIL)
- Dark --cd-accent #22c55e exact original, foreground #171717 7.87:1
Design-audit contrast 16/16 PASS both themes. Foundation screenshots
evidence/stage-1-2/showcase-{light,dark}-393.png viewed (green).
Legacy blue login remains registered debt until Stage 2A.

## G01 ZIP
Stage 1.1 ZIP independently verified: SHA256
1e26d83c4d2aa5baaa383a5cc6688c18a2f9053eb3b3d0b1e7caed9f75c20472,
591 files, no .env / node_modules / .git entries.
Stage 1.2 ZIP + SHA produced at end of this round (see report).

## G02 Role architecture (SQL/docs/tests, live NOT VERIFIED)
Migration owner runs via DIRECT_URL (direct) and owns all objects.
cd_app NOLOGIN permission bundle; cd_runtime LOGIN INHERIT cd_app,
NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS, created
without password (Karn sets it in Neon console). DATABASE_URL must be
cd_runtime pooled; DIRECT_URL migration-owner direct, never runtime.
REVOKE CREATE on public from PUBLIC/cd_app/cd_runtime. user_blocks +
system_settings: no direct cd_app/cd_runtime grants, FORCE RLS,
security-definer cd_is_blocked()/cd_maintenance_mode() only.
db/tests/rls-pilot.test.mjs now asserts effective privileges:
current_user=cd_runtime, admin != runtime/app, role flags, membership
+ usage inheritance, table ownership, schema CREATE denied, blocked
tables unreadable, TRUNCATE/REFERENCES denied.

## G03/G04/G05 Live Neon - NOT VERIFIED (no database)
Scripts ready: migration + rls-pilot (synthetic A/B/C/D, concurrency,
provisioning, blocked, privilege assertions). API code path reviewed
and fixed: withUserDb() opens ONE Pool transaction, set_config
app.user_id transaction-local from verified JWT, provisions, checks
blocked/maintenance, then handler queries in same transaction.
Exact run after Karn creates Singapore dev project + sets cd_runtime
password + Vercel env: apply migration via DIRECT_URL, then
DATABASE_URL=<cd_runtime pooled> ADMIN_DATABASE_URL=<owner direct>
node db/tests/rls-pilot.test.mjs

## G06 Blocked + provisioning (code + unit tests PASS)
api/_lib/access.ts decideAccess: blocked 403, maintenance 503,
dependency-missing (42P01/42703/42883) honest 503, never fail-open.
Provisioning INSERT ON CONFLICT (user_id) DO NOTHING + SELECT in
identity transaction; unit test proves second/concurrent calls return
first-minted UUID (src/test/api-access.test.ts, 3 tests).

## G07 Legacy PWA caches (browser PASS)
Custom src/sw.ts (injectManifest): activate explicitly deletes
study-data-cache, supabase-cache, storage-cache (+ supabase/study-data
variants, old precaches); /api + Supabase network-only; precache
campus-duty-precache-v1. Playwright seeded all three legacy caches
with private data, registered new SW, asserted deleted, precache
present. Physical-device PWA upgrade NOT VERIFIED.

## G08 Account isolation (unit + browser partial)
Unit A->logout->B clearUserState PASS. Browser: seeded user-A storage
+ legacy caches, SW upgrade deleted caches, offline reload rendered
login with no user-A data. Full authenticated account-switch in real
app NOT VERIFIED (needs live auth); React Query/Zustand clear wired in
AuthProvider signOut + user-change.

## G09 Vercel routing (real local PASS)
npx vercel@latest dev --local (CLI 69.6.0, no login, no deploy, dummy
env): /login 200 SPA, /profile 200 SPA, /api/health 503 JSON
not_configured, /api/auth/session 401 JSON, /api/tasks 401 JSON,
GET /api/tasks/:id 405 Allow PATCH,DELETE, /api/nonexistent 404 JSON,
POST /api/health 405, DELETE /api/tasks 405. Deployed routing
NOT VERIFIED.

## G10 CSP (browser PASS)
Built app served locally with vercel.json headers verbatim: CSP
enforced (default-src self, no unsafe-eval, connect-src self +
*.supabase.co https/wss, worker-src self, frame-ancestors none),
nosniff/HSTS/Permissions-Policy present, login 393 screenshot,
0 CSP console violations.

## G11 A11y foundation (browser PASS, showcase)
evidence/stage-1-2/showcase.html + screenshots viewed light/dark/
dialog/login. Keyboard traversal Open dialog > Secondary > input >
select > Save (disabled skipped), dialog focus in (Cancel), trap,
Esc restore to opener, visible focus screenshot, all visible controls
44px height measured, 320 + 200% zoom (DSF2) + 160px reflow overflow
0, reduced-motion transition 0s, English + Bangla sample renders,
light/dark states. Full WCAG manual pass on real features NOT VERIFIED
(Stage 2+ per feature).

## G12 Dependency advisory (real result, NOT clean)
npm audit still 403 policy_denied in this environment. Alternative:
OSV.dev querybatch over all 923 locked package versions: 46
vulnerable package versions. Direct runtime examples: dompurify
3.3.1 (23 advisories, 1 HIGH), react-router 6.30.1 (6, 1 HIGH),
markdown-it 14.1.1 (5, 2 HIGH), zod 3.25.76 (1 HIGH), katex 0.16.32
(1 LOW); vite 5.4.19 dev (12, 1 CRITICAL). Not claimed clean;
dependency upgrade round required before production (separate stage,
breaking-change risk, Karn/gate decision).

## G13 Clean install smoke (PASS)
Fresh copy without .env/node_modules/dist/.git: npm ci added 890
packages, dummy frontend+server env build PASS (precache 168, sw.js),
tests 5 files 26 PASS. Reproduce: copy source, npm ci,
VITE_SUPABASE_URL=https://dummy.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=dummy-publishable npm run build,
npm test.

## Rate limit
docs/rate-limit-strategy.md: bounded Postgres limiter design for
later stage; current in-memory per-instance limit unchanged.

## Verification numbers (2026-12-20 local)
- typecheck exit 0; tests 5 files 26 pass; design-audit new 18 files
  0 violations, contrast 16/16 PASS; ESLint new/touched 0; full
  ESLint 189 problems (138 errors, 51 warnings) vs 193 baseline /
  192 Stage 1.1 - zero new.
- build exit 0 (15.63s, precache 168); bundle grep
  DATABASE_URL/neondatabase/service_role/cd_runtime = 0 files;
  dist/sw.js contains legacy names only as deletion list (1 match).
- browser evidence script 16 pass 0 fail.

## Remaining only-Neon / Karn items
1. Karn: create Neon dev project Singapore, set cd_runtime password
   in console, put DATABASE_URL (cd_runtime pooled) + DIRECT_URL
   (owner direct) + Supabase vars in Vercel (never chat).
2. Then live G03/G04/G05: migration apply, RLS/API CRUD/concurrency.
3. Karn phone/PWA test; gate judgement on Stage 1 acceptance.
4. Dependency upgrade round decision (G12 findings).
