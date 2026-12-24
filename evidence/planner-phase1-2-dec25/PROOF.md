# Campus Duty Planner Phase 1+2 + Capacitor candidate

Date: 2026-12-25 Dhaka
Branch: feature/planner-phase1-2-dec25
Base: origin/main 072af8a
Status: LOCAL CANDIDATE ONLY. Karn screenshots approved. No deploy, no live migration, no APK upload, no main push.

## Built

Phase 1 planner shell
- Overview planner first: Timetable/Agenda/Calendar chips, Weekly report 7-day strip, Today pending, Tomorrow pending, Daily schedule week rows with subject dot/bar, time, room.
- Existing FAB expands Reminder / Exam / Homework into the task form with type preset.
- Agenda date filter: Yesterday, Today, Tomorrow, Next 7 days, This month, Next month, All, plus existing type filter.
- Calendar Month/Week toggle, week strip with class count, selected day class cards with time/room.

Phase 2 forms parity
- Reminder/Exam/Homework/Assignment create and edit: date, time, subject, category, duration minutes, remind offset, color, subtasks add/remove, attachments PDF/Photo/Camera, note, repeat, priority.
- Attachments upload through the existing classroom-files storage path, PDF/image allowlist, metadata persisted on the task. Cap corrected in the audit round below to 350 KB total. Storage transfer to Neon Object Storage remains NOT VERIFIED from earlier rounds.
- Discard changes confirmation on Cancel when dirty, beforeunload guard.
- Migration 0015 adds category, duration_minutes, color, remind_minutes with range/hex checks and update grant. Existing owner RLS covers new columns.
- API create/patch validation strict: category, duration, color, remind, subtasks, attachments https or bounded data URL (see audit round).

Capacitor + offline
- Capacitor 9 Android scaffold, appId io.github.sudiptokumar.campusduty, app name Campus Duty, Graduation Cap launcher icons from existing PWA icon, exact same React UI in dist.
- Plugins synced: SQLite, Camera, Filesystem, Local Notifications, Preferences.
- Offline mutation queue: idempotency key, entity/op/payload, LWW coalescing create+update, create+delete cancel, update+delete, exponential backoff cap 1h, pending/syncing banner, flush on online.
- Native SQLite store via @capacitor-community/sqlite with portable schema; web fallback localStorage. Schema maps to future Kotlin Room.
- Task create/update/delete network failure queues offline and keeps optimistic UI.
- Migration 0016 idempotency_keys with owner RLS; task create replay returns stored response.
- Native API base VITE_API_BASE_URL, CapacitorHttp, Bearer required; native WebView origins allowed only with Bearer.
- Camera/notification permission helpers request only on explicit tap.
- GitHub Actions manual workflow builds debug APK artifact. Not run.

## Verification

- Typecheck app + api: PASS
- Planner tests: phase1 2/2, phase2/offline 3/3, overview-task regression 11/11
- Full suite before overview expectation update: 267 pass, 3 fail. One fail was the old expectation that create strips subtasks/attachments, updated to new Phase 2 behavior and passing. Other 2 fails are pre-existing live-failures migration text checks, unrelated.
- Web build: PASS, PWA precache 165
- cap sync android: PASS, 5 plugins found
- Screenshots: overview-dark-393.png, exam-form-dark-393.png at 393px, mock data preview mirroring built components. Real authenticated localhost screenshot NOT VERIFIED.

## NOT VERIFIED / blockers

- APK build: no Java/Android SDK in this VM, so no local APK. CI workflow ready, not run, no upload.
- Native SQLite, camera, notifications, secure session Keystore, airplane mode, Firebase native Google sign-in: NOT VERIFIED on device.
- Migrations 0015/0016 not applied to Neon. Deploy gate: apply both before/with code deploy, else new task fields and idempotency insert fail.
- Attachment storage still legacy classroom-files bucket; private access and Neon storage transfer NOT VERIFIED.
- Offline reads are PWA cache + optimistic tasks; full offline record cache for all entities not done.
- Karn phone test and screenshot approval pending. Nothing is fixed/live from these tests alone.

## Team note

Three developer subagents were blocked by an execution-risk check on the cloned worktree and made no changes. Coordinator implemented directly in Karn's own approved repo worktree. Independent audit requested separately; result appended in final report.

## Independent audit round

First audit FAIL B1-B6 + M1-M7. Fixes applied after audit:
- B1 attachments capped 512 KB at that round, data URL persisted in owner-scoped task JSON, server validates mime/size; dead-letter drop on permanent 4xx so queue cannot poison. Superseded by the 350 KB total cap below.
- B2 queue bound to userId in memory, localStorage key, and SQLite user_id; sync starts only for signed-in user in AppShell; sign-out state clear removes campus-duty queue keys.
- B3 native CapacitorHttp sends explicit Origin https://localhost with Bearer; workflow passes Firebase public config vars; cap scripts set API base.
- B4 SQLite/Camera/LocalNotifications static imports, bundle resolves plugin code; cap sync still 5 plugins.
- B5 offline create/update/delete return success to form, form closes; idempotency key generated before first attempt and reused in queue.
- B6 idempotency claim-first insert, payload hash conflict 409, 30-day TTL cleanup, response update grant.
- M1 discard signal initial-value guard; M2 sync invalidates tasks and offline invalidation suppressed; M3 reminder scheduling on save plus category/duration/color render in Agenda; M4 class instances date-filtered; M5 planner loading/error and date deep links; M6 SQLite transaction; M7 allowBackup false.
Re-audit and device verification still pending. Attachment storage is bounded inline data, not Neon Object Storage; larger/private object storage remains future work.

## Audit blocker fix round (Dec 25, second audit)

Karn screenshots approved before this round. Still local candidate
only: no deploy, no migration applied, no main push.

- B2 cross-user queue: sync listener and backoff timer are cleaned
  up on sign-out, account switch and unmount; only one user owns
  the active sync session and a flush for another user is refused.
  Queue instances are owner-bound (foreign enqueue rejected, flush
  sends only the owner, coalescing never merges two users), and
  the send path asserts mutation.userId equals the current user.
  Sign-out purges explicitly before the session ends: in-memory
  state dropped, native SQLite rows for that user_id deleted, web
  localStorage queue and dead-letter keys removed. A generation
  counter stops an in-flight flush resurrecting purged items.
  Queue also migrates across the Firebase uid to Neon id swap so
  changes queued in that window are not stranded or purged.
- B1 attachments: honest cap is 350 KB raw in total across all
  attachments plus at most 450000 encoded data-URL characters,
  computed against the 524288-byte body cap, enforced in the form
  (actual stored size after image shrink, shown as Max 350 KB
  total), in task create/patch validation, and in the generic
  resource route (same category length, color format and
  attachment rules, so it is not a validation bypass). Server
  verifies decoded base64 size equals the declared size and the
  data URL mime equals the declared type. 413 dead-letters.
  Storage quota failure on enqueue rolls back and throws, so the
  form shows the failure instead of claiming saved offline; flush
  persistence failure surfaces in the banner. Tasks saved earlier
  with attachments over the new cap must remove an attachment
  before they can be edited again.
- B6 idempotency: subject ownership is checked before the
  idempotency claim, so a bad_subject rejection does not burn the
  key. Keys over 128 chars are rejected with 400, never truncated.
  Dead letters persist per user and the banner names the task
  title with a dismiss action. 403 no longer dead-letters; it
  retries with backoff like 401, 429, 5xx and network failures.
- B5 offline ops: edit, delete, toggle and bulk update/delete of
  a record with a queued mutation coalesce into the queue
  regardless of connectivity, so an offline-created task is never
  PATCHed by its local id and a delete cancels its queued create
  instead of being resurrected by it. Completion coalesced into a
  create is applied right after the create syncs. Toggle and bulk
  queue on network failure with honest partial outcomes. Flush
  runs after enqueue on the coalesce path, a backoff timer owns
  retries, and invalidation follows the queued outcome (and any
  other pending queue items), not navigator.onLine. Enqueue
  during an in-flight flush queues behind it and is sent in the
  same run, translated to the server id once the create lands.
  Known limit: a recurring task completed while still queued does
  not spawn its next occurrence; direct online completion does.
- M3 reminders: notification permission is requested on the
  remind-offset tap, with a denial toast. Reminder id is a stable
  hash of the task id (create uses the real task id, not the
  title; sync moves an offline reminder to the server id).
  Cancel on delete, complete, bulk complete and remind off. Web
  schedules nothing and the save toast says no alert was
  scheduled on this device.
- M5 agenda deep link: /agenda?date= sets the matching date
  filter (explicit filter param from Overview Today/Tomorrow
  links wins; otherwise the narrowest containing range), including
  when the param changes while Agenda is mounted.

Verification this round:
- New regression tests: planner-audit-dec25 20/20 and
  planner-audit-ui-dec25 7/7, covering each blocker area above.
- Targeted suite (planner, audit, overview-task, clear-user-state,
  all-input, api-validate, post-reload): 78/78 pass, 9 files.
- Full suite: 295 pass, 2 fail. Both fails are pre-existing in
  files untouched by this work: api-security size-limit
  expectation against the 524288 body cap, and the
  live-failures-dec22 migration text check.
- Typecheck app + api: PASS. ESLint on changed files: 0 errors,
  5 pre-existing fast-refresh warnings.
- NOT VERIFIED: native SQLite purge and reminder cancel/schedule
  on a real device, APK build, migrations 0015/0016 on Neon,
  Karn phone test of this round. Nothing here is live or fixed
  on device from these tests alone.

## Re-audit round 2
Independent re-audit PASS for candidate debug APK only (not main deploy approval). Full suite 295 pass, 2 pre-existing fail. Build pass, precache 165, cap sync 5 plugins. Workflow also triggers on push to feature/planner-phase1-2-dec25 so CI can run before merge. Migrations 0015/0016 still not applied; device NOT VERIFIED.
