# Campus Duty Stage 1.3 dependency security evidence

Date 2026-12-20, branch feature/neon-foundation, local only.
No push/deploy/production/account/credentials. No secret values printed.
React retained 18.3.1. No `npm audit fix --force`. No feature redesign.
Gate: Stage 1.2 CONDITIONAL PASS, green accepted, G12 REJECTED,
upgrade before Stage 2A and before dev DB credentials.

Rollback: package.json + package-lock.json snapshots per group in
evidence/stage-1-3/checkpoints/ (00-before, 01-vite, 02-runtime-libs,
03-zod, 04-transitive, 05-vitest4-overrides, 06-lock-sync). No local
commits made; history untouched.

## Why npm audit is not the scanner
`npm audit` returns 403 policy_denied in this environment (managed
registry policy blocks POST /-/npm/v1/security/audits/quick). That is
an environment policy, not a clean result. OSV.dev querybatch over
every locked version is the scanner of record
(scripts/evidence/osv-scan.mjs, raw JSON in evidence/stage-1-3/).

## OSV before / after
- Before: 923 locked versions scanned, 46 vulnerable
  (CRITICAL 4, HIGH 28, MODERATE 11, LOW 3)
- After npm update only: 889 scanned, 7 vulnerable
  (CRITICAL 1, HIGH 1, MODERATE 5)
- Final: 873 scanned, 1 vulnerable (HIGH 1: react-router, justified
  below). Critical 0, moderate 0, low 0, unreviewed 0, suppression 0.
  High is NOT 0 in raw OSV because the only fix is react-router
  7.18.3/8.3.1 and the gate requires staying on v6; see justification.

## Per-group upgrades (all gate versions verified in registry first)
1. Vite 5.4.19 -> 6.4.6 (not Vite 8), Vitest 3.2.4 -> 3.2.7 first.
   Dev server host "::" -> "127.0.0.1" (localhost only; verified
   LISTEN 127.0.0.1:8080, HTTP 200). Tests/build/PWA precache 168 OK.
   REGRESSION FOUND + FIXED: production build black-screened
   (React namespace undefined, useLayoutEffect) because manualChunks
   split react/router across chunks; dev was fine. Fix: react,
   react-dom, react-router(-dom), @remix-run/router, scheduler share
   react-vendor chunk. Rebuilt login renders, browser 16/16.
2. DOMPurify 3.3.1 -> 3.5.1, react-router-dom 6.30.1 -> 6.30.6
   (stays v6; @remix-run/router 1.23.0 -> 1.23.4),
   markdown-it 14.1.1 -> 14.3.4 (linkify-it 5.0.4),
   KaTeX 0.16.32 -> 0.18.11. New unit tests: markdown render,
   DOMPurify strips script/onclick/javascript:, KaTeX render + throw.
3. Zod 3.25.76 -> 4.6.7. Only consumer is api/_lib/validate.ts
   (no RHF zodResolver usage in code; no other lockfile dependent
   declares zod, so no Zod 3 conflict / forced override).
   REGRESSION FOUND + FIXED: Zod 4 .partial() keeps .default(), so
   empty task patch passed and patches silently reset type/priority.
   taskPatchSchema now explicit without defaults; z.url()/z.uuid()
   Zod 4 forms. Schema tests cover strict/UUID/size/optional/
   nullable/defaults/empty-patch/spoofed userId.
4. Transitive: `npm update` within declared ranges (369 changed).
   Then Vitest 3.2.7 -> 4.1.12 (dev only; fixes tinypool CRITICAL by
   removal, @vitest/mocker + vitest MODERATE; peer vite ^6 satisfied).
   npm arborist edgesOut bug required --legacy-peer-deps for that one
   install; lock then resynced by adding explicit
   @testing-library/dom@10.4.2 devDep so plain `npm ci` passes.
   tsconfig.app types += "node" (Vitest 4 globals no longer pull it).
   Scoped overrides only: workbox-build>glob ^14.0.6 (installed
   14.0.9, brings minimatch 11.0.19), @tailwindcss/typography>
   postcss-selector-parser ^6.1.6. PWA build precache 168 after.
   Note: npm update also moved in-range packages (Radix, framer-motion
   12.43.0, react-query, eslint 9.39.5, vite-plugin-pwa 1.3.0,
   playwright). Full regression suite below covers the result;
   checkpoint 04-transitive allows rollback of the whole group.

## All 46 vulnerable versions reconciled
| package | before | severity | advisories | now |
|---|---|---|---|---|
| @babel/core | 7.28.6 | LOW | 1 | 7.29.21 |
| @babel/plugin-transform-modules-systemjs | 7.28.5 | HIGH | 1 | 7.29.18 |
| @humanfs/node | 0.16.6 | MODERATE | 1 | 0.16.8 |
| @isaacs/brace-expansion | 5.0.0 | HIGH | 1 | removed |
| @remix-run/router | 1.23.0 | HIGH | 2 | 1.23.4 |
| @tootallnate/once | 2.0.0 | LOW | 1 | 2.0.1 |
| @vitest/mocker | 3.2.4 | MODERATE | 2 | 4.1.12 |
| baseline-browser-mapping | 2.9.17 | MODERATE | 1 | 2.11.45 |
| brace-expansion | 2.0.2 | HIGH | 7 | 5.1.6,1.1.22,2.1.8 |
| brace-expansion | 1.1.12 | HIGH | 7 | 5.1.6,1.1.22,2.1.8 |
| browserslist | 4.28.1 | HIGH | 2 | 4.29.6 |
| cross-spawn | 7.0.6 | CRITICAL | 3 | 7.1.2 |
| dompurify | 3.3.1 | HIGH | 23 | 3.5.1 |
| esbuild | 0.21.5 | MODERATE | 1 | 0.25.12 |
| fast-uri | 3.1.0 | HIGH | 12 | 3.1.9 |
| flatted | 3.3.1 | HIGH | 2 | 3.6.1 |
| form-data | 4.0.5 | HIGH | 1 | 4.0.7 |
| glob | 10.4.5 | HIGH | 3 | 14.0.9 |
| glob | 11.1.0 | MODERATE | 2 | 14.0.9 |
| js-yaml | 4.1.0 | HIGH | 5 | 4.3.3 |
| katex | 0.16.32 | LOW | 1 | 0.18.11 |
| linkify-it | 5.0.0 | HIGH | 2 | 5.0.4 |
| lodash | 4.17.21 | HIGH | 2 | 4.18.1 |
| markdown-it | 14.1.1 | HIGH | 5 | 14.3.4 |
| minimatch | 9.0.5 | HIGH | 5 | 11.0.19,5.1.9,3.1.5 |
| minimatch | 5.1.6 | HIGH | 3 | 11.0.19,5.1.9,3.1.5 |
| minimatch | 3.1.2 | HIGH | 3 | 11.0.19,5.1.9,3.1.5 |
| minimatch | 10.1.1 | HIGH | 5 | 11.0.19,5.1.9,3.1.5 |
| nanoid | 3.3.11 | HIGH | 3 | 3.3.20 |
| picomatch | 2.3.1 | HIGH | 2 | 4.0.7,2.3.2 |
| picomatch | 4.0.3 | HIGH | 2 | 4.0.7,2.3.2 |
| postcss | 8.5.6 | HIGH | 4 | 8.5.35 |
| postcss-selector-parser | 6.0.10 | MODERATE | 1 | 6.1.6 |
| postcss-selector-parser | 6.1.2 | MODERATE | 2 | 6.1.6 |
| react-router | 6.30.1 | HIGH | 6 | 6.30.6 (see below) |
| semver | 6.3.1 | MODERATE | 1 | 6.3.2,7.8.6 |
| semver | 7.7.2 | MODERATE | 1 | 6.3.2,7.8.6 |
| serialize-javascript | 6.0.2 | HIGH | 3 | 7.1.5 |
| source-map-js | 1.2.1 | HIGH | 1 | 1.3.0 |
| terser | 5.46.0 | MODERATE | 1 | 5.51.4 |
| tinypool | 1.1.1 | CRITICAL | 2 | removed |
| vite | 5.4.19 | CRITICAL | 12 | 6.4.6 |
| vitest | 3.2.4 | CRITICAL | 2 | 4.1.12 |
| ws | 8.19.0 | HIGH | 3 | 8.23.4 |
| yaml | 2.6.0 | MODERATE | 1 | removed |
| zod | 3.25.76 | HIGH | 1 | 4.6.7 |

## Remaining vulnerability: react-router 6.30.6 (justified, reviewed)
6.30.6 is the latest v6 in the registry; 4 advisories remain, fixed
only in 7.18.0/7.18.3/8.3.1. Gate requires staying on v6, so raw
OSV high = 1 cannot reach 0 without violating the gate. Individual
review:
- GHSA-337j-9hxr-rhxg MODERATE SSR deserializeErrors constructor
  injection: no SSR, no deserializeErrors in code (grep 0).
- GHSA-7m2v-44vx-v55w MODERATE open redirect via redirect(): no
  redirect() usage (grep 0); Navigate targets are internal literals.
- GHSA-wrjc-x8rr-h8h6 MODERATE open redirect via Link/useNavigate
  backslash: Link/navigate targets in code are internal static paths.
- GHSA-x8j4-g9rr-8j87 HIGH polynomial ReDoS in matchPath trailing
  slash: client-only SPA matching; worst case is CPU in the
  visitor's own browser, no server/shared resource. Mitigated:
  src/lib/pathGuard.ts bounds pathname to 512 chars / 8 trailing
  slashes before first router match (main.tsx replaceState), unit
  tested. Residual risk accepted pending a future router v7 stage
  decision by Karn/gate; NOT suppressed in OSV output.

## Gate conditions from Stage 1.2
- Pool transaction same client: drizzle-orm neon-serverless
  session.js transaction() does client.connect() once, wraps that
  single client in NeonSession, begin/commit/rollback on it, release
  in finally. Every tx statement (set_config, provisioning, blocked
  check, handler) runs on that checked-out client. Code-reviewed;
  live Neon NOT VERIFIED.
- Blocked/maintenance no committed provisioning: FIXED this round.
  Previously provisioning insert committed even on rejection (normal
  return commits). Now runAccessGate reads external block/maintenance
  BEFORE provisioning (rejected = no insert), and profile-flag block
  or missing row throws AccessAbort forcing rollback. Unit tests:
  provision never called when blocked/maintenance; AccessAbort on
  profile block / missing row; clean user passes.
- Dark green foreground exact: --cd-accent #22c55e (original green,
  exact), --cd-accent-foreground #171717, contrast 7.87:1 (computed
  + design-audit line "dark accent-foreground/accent #171717 on
  #22c55e = 7.87:1 PASS"). Light: #15803d / #ffffff = 5.02:1.

## Verification (real output, final combined tree)
- Plain `npm ci` in clean copy: added 829 packages, exit 0;
  clean-copy tests 8 files 37 pass, build precache 168.
- typecheck exit 0; tests 8 files, 37 pass (was 26 at Stage 1.2;
  +access-gate 3, +validate 3, +markdown 3, +path-guard 2).
- ESLint new/touched files 0; full 186 problems (138 errors,
  48 warnings) vs 189 Stage 1.2 / 193 baseline: zero new.
- Design audit new 18 files 0 violations, contrast 16/16 PASS.
- Build exit 0, precache 168 entries, dist/sw.js + manifest present;
  bundle grep DATABASE_URL/neondatabase/service_role/cd_runtime:
  0 files. Legacy cache names in sw.js only as deletion list.
- Browser evidence 16 pass 0 fail (CSP enforced 0 violations, legacy
  PWA caches deleted, offline isolation, a11y showcase).
- Vercel local routing: /login 200 SPA, /profile 200 SPA,
  /api/health 503 JSON, /api/auth/session 503 JSON (env missing in
  that run), /api/tasks 503 JSON, /api/nonexistent 404 JSON,
  GET /api/tasks/:id 405, POST /api/health 405.
- Route smoke 37/37 pass (scripts/evidence/route-smoke.mjs).
- Screenshots viewed: evidence/stage-1-3/showcase-light-393.png,
  showcase-dark-393.png (green accent both), login-csp-393.png
  (legacy blue login, Stage 2A debt).

## NOT VERIFIED
Live Neon migration/RLS/API CRUD/concurrency, Karn phone/PWA test,
deployed Vercel routing/CSP, Lighthouse, full WCAG manual pass,
authenticated screens, react-router v7 migration (future decision).
