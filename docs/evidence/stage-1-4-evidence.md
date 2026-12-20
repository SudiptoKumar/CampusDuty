# Campus Duty Stage 1.4 React Router v7 evidence

Date 2026-12-20, branch feature/neon-foundation, local only.
Karn authorized 17:19 Dhaka. No push/deploy/production/account/credentials.
React/ReactDOM retained 18.3.1 (now pinned exact), Vite 6.4.6,
BrowserRouter architecture, no SSR/Framework Mode/React 19/Vite 8/redesign.
Stage 1.3 ZIP preserved as rollback
(SHA-256 233b1d2d3e53bba69a61b294eb735425a208dc338fc32ef8cf4be19569d86ad8).

## Registry / Node confirmation
- react-router-dom@7.18.8 and react-router@7.18.8 both exist in registry;
  engines node >=20.0.0, peers react/react-dom >=18.
- Local Node v24.22.1. package.json engines updated >=22 <23 -> >=20.0.0
  (router requires 20+; previous range also excluded the Node actually used).

## Future-flag sequence on v6 (each with full routing regression)
BrowserRouter FutureConfig in v6.30.6 has exactly two flags; the other
v7 flags (fetcherPersist, normalizeFormMethod, partialHydration,
skipActionErrorRevalidation, prependBasename) are data-router only and
not applicable to this BrowserRouter app (no loaders/actions/fetchers).
1. Baseline v6 (no flags): routing script 18 pass 0 fail, routes 37/37.
   Two baseline findings fixed first (below).
2. v7_startTransition: build precache 168, routing 18/18.
3. + v7_relativeSplatPath: build precache 168, routing 18/18.
4. Upgrade to 7.18.8: v7 BrowserRouter has no `future` prop (typecheck
   error proved it); prop removed, behaviours are now defaults.
   src/App.tsx net diff vs original: zero.

## Baseline findings fixed in this round
- CSP connect-src allowed *.supabase.co but the actual Supabase host is
  a lovable.cloud subdomain, so every Supabase fetch was CSP-blocked in
  the local header test (previous login-only check missed it). Added the
  exact host (https + wss) to connect-src; wildcard not widened.
  After fix: CSP violations 0 across all 37 routes.
- Routing script PWA section now uses a fresh browser context
  (seed legacy caches before new SW activation = real upgrade scenario);
  previous same-context re-register did not re-fire activate.

## Upgrade
- react-router-dom 6.30.6 -> 7.18.8 exact; react-router 7.18.8 transitive.
- @remix-run/router removed automatically by npm (obsolete in v7);
  vite.config manualChunks remix rule removed, react-vendor chunk kept.
- Pathname guard REMOVED (src/lib/pathGuard.ts, main.tsx hook, its test):
  GHSA-x8j4-g9rr-8j87 is fixed in v7. Evidence: OSV 0 vulnerable;
  new src/test/router-v7.test.ts pins matchPath behaviour incl.
  5000 trailing slashes matching in <1000ms and encoded params.
  Guard also rewrote legit long URLs to "/", so removal is a fix.

## OSV (scanner of record; npm audit 403 = managed-registry policy)
- Before (Stage 1.3 final): 873 scanned, 1 vulnerable package (HIGH 1,
  react-router 6.30.6, 4 unique advisories).
- After: 874 scanned, 0 vulnerable packages, 0 unique advisories.
  Critical 0, High 0, Moderate 0, Low 0, unreviewed 0, suppressed 0.
- Raw: evidence/stage-1-4/osv-after.json.

## File-count comparison Stage 1.2 (609) vs Stage 1.3 (554), net -55
Explained, no files lost: Stage 1.2 ZIP contained 90 directory entries
(zipfile namelist: 609 entries = 519 files + 90 directories);
Stage 1.3 ZIP contained 554 entries, all files, no directory entries.
519 files + 35 files added in Stage 1.3 (27 evidence, 4 src, 3 scripts,
1 docs) = 554. Net entry change -90 + 35 = -55. Verified by listing
both archives and set difference.

## Verification (real output, final tree)
- typecheck exit 0; tests 8 files, 38 pass (path-guard 2 removed,
  router-v7 3 added; was 37).
- ESLint touched files 0; full 186 problems (138 errors, 48 warnings),
  identical to Stage 1.3: zero new.
- Design audit 18 files 0 violations; contrast 16/16 PASS
  (light accent #ffffff on #15803d 5.02:1, dark #171717 on #22c55e 7.87:1).
- Build exit 0, precache 168 entries (3589.08 KiB); bundle grep
  DATABASE_URL/neondatabase/service_role/cd_runtime: 0 files.
- Routing browser script (scripts/evidence/stage-1-4-routing.mjs):
  18 pass 0 fail - all 37 routes direct-URL (protected -> /login,
  public render, wildcard 404 page), login render, Link nav
  login->signup, back/forward, query+fragment, encoded param,
  dynamic post/import token, trailing slash, protected deep link,
  keyboard focus to email input, legacy PWA caches deleted,
  precache present, offline reload shell with no user-A data,
  CSP violations 0, page errors 0.
- Vercel local (vercel dev --local 69.6.0, no login/deploy):
  /login 200 SPA, /profile 200 SPA, /api/health 503 JSON,
  /api/auth/session 503 JSON, /api/tasks 503 JSON,
  /api/tasks/test-id 405 JSON, /api/nonexistent 404 JSON,
  POST /api/health 405. (503 = honest not-configured, no DB env.)
- Clean copy (no .env): npm ci exit 0, tests 38 pass.
- Screenshots viewed: evidence/stage-1-4/showcase-light-393.png,
  showcase-dark-393.png (green accent), login-393.png
  (legacy blue login, Stage 2A debt), offline-393.png.

## NOT VERIFIED
Live Neon migration/RLS/API CRUD/concurrency, Karn phone/PWA test,
deployed Vercel routing/CSP, Lighthouse, full WCAG manual pass,
authenticated screens / authenticated A->B account switch.
