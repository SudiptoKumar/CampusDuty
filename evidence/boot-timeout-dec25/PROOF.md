# Boot skeleton stuck fix - Dec25

## Evidence from Karn video
- Video 10.3s, frames f01 (0s) and f10 (9s) identical: logo, "Campus Duty",
  "Student planner", progress bar, 3 skeleton rows. No homepage, no login.

## Root cause
No timeout existed anywhere on the boot path:
- `isLoading` cleared only after `applyFirebaseUser`, which awaited
  `checkAccess` -> `/api/bootstrap`.
- `firebaseIdToken` awaited `authStateReady()` and `getIdToken()` unbounded.
- Web `fetch` and native `CapacitorHttp.request` had no deadline.
- `onAuthStateChanged` never firing (WebView persistence stall) left
  `isLoading=true` forever.
- CI sets unset Firebase vars to empty string; `??` defaults kept `''`,
  disabling Firebase in the APK.
- CI minted a new debug signer per run, causing install conflicts.

## Fix
- `src/lib/timeout.ts`: `withTimeout`, `fetchWithTimeout` (abort deadline).
- AuthProvider: 6s hard boot deadline, `bootError` + `retryBoot`,
  cached user (`campus-duty-cached-user`, UI only, API still token-gated,
  cleared on sign-out by clearUserState), `checkAccess` background.
- ProtectedRoute: skeleton only when loading with no cached user;
  error screen with Try again + Go to sign in.
- Firebase: `||` defaults for empty env, 4s token/state deadlines.
- API: web abort 12s, native connect 8s / read 12s / total 15s.
- index.html: 8s boot watchdog adds "Taking too long to start" + Try again.
- Android: pinned debug signer via CI cache (private key never in repo),
  versionCode 2 / 1.0.1.
  One last uninstall needed for the old differently-signed APK; after
  that, CI APKs install over each other.

## Verification
- Audit round 1 FAIL B1-B3, fixes: cached id seeds purge ref,
  authVerified gates offline sync + profile query, PageLoader 10s
  watchdog, API body 5s deadline, keystore CI cache not repo.
- Regression `boot-skeleton-timeout-dec25.test.ts` 11/11: hung promise
  rejects at deadline, hung fetch aborts, source guards.
- Full suite 307 pass, 2 pre-existing fail.
- Build pass, precache 165.
- Localhost 393px, Firebase/API blocked: resolved to login in 2.4s
  (`boot-resolved-393.png`), no skeleton hang.
- JS bundle blocked: watchdog fired with retry
  (`boot-watchdog-retry-393.png`).

## NOT VERIFIED
- Karn phone install/sign-in/homepage with new APK.
- Native Firebase persistence behavior on his device.
