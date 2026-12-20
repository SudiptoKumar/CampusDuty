# Campus Duty - Stage 0 baseline + Stage 1 foundation evidence

Date: 2026-12-20. Branch: `feature/neon-foundation` (local only, not pushed).
Base: `main` 26cdc2d. Production unchanged. Karn approved Stage 0 + 1 only;
Stage 1 is not accepted until Karn and the ChatGPT gate judge this evidence.

## Inventory (real counts, grep/find on base tree)

- Source: 368 files under `src/`, 281 `.tsx`.
- Routes: 37 `<Route path=…>` in `src/App.tsx` (recounted 2026-12-20
  Stage 1.1: `grep -c '<Route path' src/App.tsx` = 37, including the
  `*` wildcard; the earlier 38 was wrong) - public: `/login`, `/signup`,
  `/u/:username`, `/u/:username/p/:slug`, `/p/:slug`, `/import`,
  `/import/:token`, `*` (404). Protected: `/` dashboard, `/classroom`,
  `/classroom/post/:id`, `/agenda`, `/calendar`, `/timetable` (+add/edit/
  occurrences), `/subjects` (+add/:id/edit), `/announcements`, `/teachers`
  (+add/:id), `/profile`, `/settings`, `/whats-new`, `/admin`, `/notes`
  (+new/:id/edit), `/exam-mode`, `/tools` (+:appId), `/marketplace`,
  `/notifications/:id`. Attendance and grades have feature folders but no
  top-level route (reached inside other screens) - verify in their stages.
- Feature folders: 23 under `src/features` (recounted: directory
  listing; the earlier 22 undercounted the list below, which names 23) (admin, agenda, announcements,
  attendance, auth, calendar, classroom, dashboard, exam-mode, grades,
  import, marketplace, notes, notifications, onboarding, profile,
  recordings, settings, subjects, teachers, timetable, tools, whats-new).
- The 14 standardisation features, file counts: dashboard 46, agenda 8,
  timetable 14, attendance 3, grades 4, subjects 7, teachers 5, classroom
  12, announcements 1, calendar 1, profile 9, onboarding 7, admin 17,
  auth 5.
- Dialogs: 28 files reference Dialog. Forms: 17 files use useForm or form.
- Supabase: 82 source files reference supabase. Most-queried tables:
  profiles (12), tasks (11), classes (10), subjects (9), teachers (8),
  subject_teachers (8), classroom_posts (8), class_teachers (8), notes (6),
  grades (6), attendance (6), terms (5). Storage buckets referenced:
  classroom-files, avatars.
- Supabase schema (recounted Stage 1.1, method in
  `docs/schema-reconciliation.md`): 56 migration files, 35 distinct
  tables (`CREATE TABLE` after comment-strip; raw grep's 36th name
  `to` is a comment false positive), RLS enabled on all 35 distinct
  tables (37 grep lines, 2 are comments), 146 `CREATE POLICY` lines
  = 142 real statements + 4 comments, 15 `DROP POLICY`; effective
  policies after create/drop replay in migration order keyed by
  (table, name): 128 (121 public tables + 7 storage.objects). Edge functions:
  cleanup-messages, publish-scheduled-posts. RLS pattern: owner-only via
  `auth.uid() = user_id`.
- Auth flows: signUp, signInWithPassword, signOut, onAuthStateChange in
  `src/features/auth/AuthProvider.tsx`. Password reset: NOT VERIFIED
  (no resetPassword call found in auth feature grep).
- Existing tests before Stage 1: 1 file, 1 test (`src/test/example.test.ts`,
  placeholder assertion). No feature, API, or accessibility tests.
- Dependencies: React 18, Vite 5, Tailwind 3, shadcn/Radix, React Query,
  Zustand, framer-motion, recharts, vite-plugin-pwa, @supabase/supabase-js.
  Node engine pinned >=22 <23 in package.json; local node was v24 (install
  and build still passed; engine warning only).

## Full screen / dialog register (Stage 1.1, beyond the 14 features)

Method: 37 routes from `src/App.tsx`; feature folders + file counts
from directory listing; dialog/sheet files = 52 files containing
`<Dialog`/`<Sheet`/`<AlertDialog`/`<Drawer` (46 outside `src/components/ui`
primitives). All 23 feature folders with file counts: admin 17,
agenda 8, announcements 1, attendance 3, auth 5, calendar 1,
classroom 12, dashboard 46, exam-mode 2, grades 4, import 4,
marketplace 3, notes 3, notifications 2, onboarding 7, profile 9,
recordings 1, settings 4, subjects 7, teachers 5, timetable 14,
tools 67, whats-new 2.

Routed screens (37): public `/login`, `/signup`, `/u/:username`,
`/u/:username/p/:slug`, `/p/:slug`, `/import`, `/import/:token`,
`*` NotFound (`src/pages/NotFound.tsx`). Protected (AppShell unless
noted): `/` BentoDashboard, `/classroom`, `/classroom/post/:id`
(no shell), `/agenda`, `/calendar`, `/timetable` + `/add` + `/edit/:id`
+ `/occurrences` (no shell), `/subjects` + `/add` + `/:id` +
`/:id/edit` (no shell), `/announcements`, `/teachers` + `/add` +
`/:id` (no shell), `/profile`, `/settings`, `/whats-new`, `/admin`,
`/notes` + `/new` + `/:id/edit` (no shell), `/exam-mode`, `/tools` +
`/tools/:appId` (no shell), `/marketplace`, `/notifications/:id`.

Expanded areas (route / files / data):

- Notes: `/notes`, `/notes/new`, `/notes/:id/edit`;
  `NotesPage.tsx`, `NoteEditorPage.tsx`; table `notes`; delete dialog
  in NotesPage.
- Exam mode: `/exam-mode`; `ExamModePage.tsx` (519 lines); reads
  tasks/subjects/grades hooks; also a Tools entry pointing here.
- Tools: `/tools`, `/tools/:appId`; 67 files, 20 registry entries in
  `ToolsPage.tsx` (pomodoro, cgpa-calc, flashcards, unit-converter,
  qr-code, habit-tracker, quick-poll, tts, dice-coin, meeting-cost,
  snake, tetris, 2048, group-maker, tutor-match, study-rooms,
  expense-tracker, exam-mode link, docflow external link,
  announcements CR link). Backed variously by local stores
  (cgpa/flashcards/habits/pomodoro/tts) and tables (`polls`,
  `poll_votes`, `tutor_profiles`, `study_rooms`,
  `study_room_members`, `expenses`). Sheets: cgpa AddCourse/Settings,
  flashcards CreateDeck, habits AddHabit, pomodoro Settings,
  TutorMatchmaker dialog.
- Marketplace: `/marketplace`; `MarketplacePage.tsx` (inline
  CreateListingSheet), `components/InboxSheet.tsx`,
  `components/MessageSheet.tsx`; tables `marketplace_listings`,
  `direct_messages` (7-day cleanup job - see schema doc).
- Notifications: `/notifications/:id` `NotificationDetailPage.tsx`;
  `NotificationPanel` + unread badges in Sidebar/MobileDrawer;
  tables `app_notifications`, `user_notification_reads`,
  `user_activity_notifications`. No notifications list route - panel
  only, detail by id.
- Announcements: `/announcements`; `AnnouncementsPage.tsx` is a
  class-announcement message generator over classes/subjects/
  subject_teachers - it does NOT read `app_notifications` (verified
  Stage 1.1) and there is no `announcements` table.
- Import / shared links: `/import` (6-digit code,
  `ImportByCodePage.tsx`), `/import/:token` (`ImportPage.tsx`),
  `ImportSuccessOverlay.tsx`, `PendingImportHandler.tsx`
  (localStorage pending token/code resumed after login); tables
  `shared_links`, `import_history`; share side is Settings
  `ShareDataSheet.tsx`.
- Settings: `/settings`; `SettingsPage.tsx`,
  `components/ProfileSection.tsx`, sheets `ShareDataSheet.tsx`,
  `ExportImportSheet.tsx` (export/import data).
- Recordings: NO route, NO import anywhere - `RecordingsPage.tsx`
  (23 lines) is an orphaned empty-state placeholder. NOT VERIFIED as
  a live feature; do not build a recordings stage on it without
  Karn's word.
- Attendance / Grades: same orphan pattern - `AttendancePage.tsx` /
  `GradesPage.tsx` exist with Add/Edit forms and dialogs but no route
  and no importer found by grep; data still surfaces in dashboard
  widgets. Reachability NOT VERIFIED (possibly removed navigation).
- What's New: `/whats-new`; `WhatsNewPage.tsx`; reads
  `app_notifications` via `useAppNotifications`.
- Public profiles/posts: `/u/:username` `PublicProfilePage.tsx`
  (+ ProfileShareSheet, privacy settings), `/u/:username/p/:slug`
  and `/p/:slug` `PublicPostPage.tsx`; RPC-backed
  (`get_public_profile*`, `get_public_post_by_slug`).
- Maintenance / blocked gates (no route; `ProtectedRoute` in
  `src/App.tsx` swaps the whole screen): `src/pages/MaintenancePage.tsx`
  when `system_settings.maintenance_mode` is on (admins bypass,
  verified in `ProtectedRoute`), `src/pages/BlockedPage.tsx` when
  `is_user_blocked` (reason + expiry shown). Onboarding wizard
  (`src/features/onboarding/`, 5 steps) overlays protected screens
  until profile setup completes; `PendingImportHandler` and
  `PWAInstallBanner` mount in the same wrapper.
- Error / not-found: `*` → `NotFound.tsx` (23 lines). No
  ErrorBoundary anywhere in `src/` (grep: 0) - render errors have no
  fallback screen; `AuthLoadingScreen`, `OfflineBanner`,
  `PWAInstallBanner`, `DashboardSkeleton` are the loading/offline
  states in `src/components/shared/`.
- Shell dialogs: MobileDrawer, FAB, NotificationPanel
  (`src/components/layout/`), ImageCropperDialog (shared); per-feature
  sheets/dialogs in admin (Block/Delete/Edit user, UserInsight,
  moderation, notifications), agenda (task detail, date/time pickers,
  settings), classroom (edit post, scheduled posts, search, user
  profile), profile (edit, share), subjects/teachers (add/edit
  pages + delete dialogs), timetable (class detail, occurrence
  add/edit, repeat, subject/teacher pickers).

## Design baseline

- Existing system: shadcn HSL variables in `src/index.css` ("Cozy Student
  Home", warm coral primary, dark default, `.light` class for light),
  Tailwind config maps colours to those variables, radius 1.25rem,
  system font stack + Hind Siliguri from Google Fonts CDN in index.html
  (violates no-Google-Fonts rule; fix in a later stage with self-hosting).
- Legacy slop counts (`npm run design-audit:legacy`, 371 files):
  hex-outside-tokens=132, glass-blur=69, transition-all=104, gradient=90,
  banned-word=28, console=79, emoji-icon=94, todo-stub=1. These are
  baseline only; features are fixed one by one, never mass-edited.
- Baseline screenshots: `evidence/baseline/login-{320,360,393,768,1280,1536}.png`
  from the locally built app. Viewed 393 and 1280: login renders and is
  usable, but accent colour differed between loads (green phone, purple
  desktop) and the phone title was mid typing-animation ("Campu|").
  Brand colour is not stable - a Stage 2 auth finding.
- Authenticated screens: NOT VERIFIED (no credentials used, by design).

## Security baseline

- `.env` was committed in the public repo with only `VITE_SUPABASE_*`
  publishable-key variables (names checked, values never printed/copied).
  Stage 1 untracks it (`git rm --cached`); `.gitignore` already covered
  `.env`. Git history still contains it - history rewrite and key
  rotation are Karn decisions, not done here. Full-history secret
  scan: DONE Stage 1.1, redacted report in
  `docs/evidence/secret-scan.md` - 1 anon (publishable) JWT in the
  single historical `.env` blob, 0 service-role/postgres/private-key
  values in history.
- `vercel.json` had no security headers and a catch-all rewrite that
  would swallow `/api/*`. Stage 1 fixes the rewrite and adds nosniff,
  Referrer-Policy, X-Frame-Options DENY, Permissions-Policy, HSTS.
  Strict CSP: NOT VERIFIED - the app uses Google Fonts and inline styles;
  a strict policy needs its own audit stage so it does not break login.
- `index.html` viewport sets `maximum-scale=1.0, user-scalable=no` -
  zoom disabled, WCAG failure. Fix with auth stage (not silently changed
  in foundation to keep visual change minimal and reviewable).

## Per-feature risks (from gate plan, confirmed where noted)

Dashboard card overload and possible hardcoded stats; agenda status/date
confusion and lost edits; timetable overlap, timezone, crowded mobile
grid; attendance percentage math; grades GPA methodology and chart
honesty; subjects duplicates; teachers contact privacy; classroom
ownership, moderation, unsafe files; announcements buried notices and
read state; calendar timezone and overflow; profile validation and data
loss; onboarding length and resume; admin client-only role checks and
audit trail; auth session, validation, reset flow, unstable brand colour
(observed), zoom disabled (observed).

## Stage 1 foundation built

- `src/styles/tokens.css` - `--cd-*` tokens: 10-step neutral, one accent,
  semantic colours, spacing 4-128, type 12-60, 3 radii, 3 shadows, motion,
  layout, light + dark. Legacy HSL variables untouched; no feature redesign.
- `src/styles/globals.css` - overflow-x clip, instant focus-visible ring,
  16px inputs, reduced-motion. Imported once in `src/main.tsx`.
- `scripts/design-audit/design-audit.mjs` - fails on transition-all,
  gradient, glass-blur, banned words, TODO/stub, console, emoji icons,
  hex outside tokens. `--legacy` reports baseline counts.
- `scripts/design-audit/screenshots.mjs` + `evidence/` manifest template.
- API (Vercel Functions, server only): `api/health.ts`,
  `api/auth/session.ts`, `api/profile/index.ts`, `api/subjects/index.ts`,
  `api/tasks/index.ts`, `api/tasks/[id].ts`, shared `api/_lib/`
  (http, auth, db, validate). Supabase JWT verified server-side, identity
  never from the client, 401 invalid, 503 honest not-configured, Zod
  validation, ownership in every query, Drizzle parameterized queries.
- `db/migrations/0001_stage1_foundation.sql` - Stage 1.1 narrowed the
  executable pilot to profiles, subjects, tasks only. The earlier
  draft's extra tables were gate findings and are REMOVED:
  departments/enrollments (new, unjustified), semesters (duplicate of
  canonical terms), timetables (duplicate of canonical classes),
  announcements (not a source table). Full 35-table mapping,
  admin_audit_logs→audit_logs rename, and function/trigger/edge
  disposition: `docs/schema-reconciliation.md`. Not applied anywhere.
- Deps added: @neondatabase/serverless, drizzle-orm, playwright (dev).
- `.env.example`: names only, server + frontend separated.

## Verification (shown output, 2026-12-20 local)

- Clean install: `npm ci` added 886 packages, exit 0.
- TypeScript: `npm run typecheck` (app + api) exit 0.
- Tests: 2 files, 6 tests, all pass (1 pre-existing + 5 new API tests:
  health not-configured, session 401, session 503, bearer parsing,
  task validation incl. spoofed userId rejected).
- Design audit new files: 12 files, 0 violations.
- ESLint new files: exit 0. Full repo lint: 193 problems (142 errors,
  51 warnings) - identical before and after Stage 1, pre-existing.
- Production build: exit 0, built in 23.08s, PWA precache 168 entries.
  Chunk-size warnings pre-existing (viz-vendor 534 kB). Client bundle
  grep for DATABASE_URL/neondatabase: no matches.
- Screenshots: 6 login viewports captured and 393/1280 viewed.

## NOT VERIFIED

- Live Neon connection and pilot API against a real database - needs
  Karn's free Neon project and DATABASE_URL set by Karn in Vercel
  (never in chat). Health/API return honest 503 until then.
- RLS policies in the SQL file (app.user_id wiring unproven on Neon).
- Authenticated screens, password reset flow, strict CSP, Lighthouse,
  WCAG manual keyboard pass. (Full-history secret scan completed
  Stage 1.1 - see `docs/evidence/secret-scan.md`.)
- Karn phone test. ChatGPT gate judgement of this evidence.
