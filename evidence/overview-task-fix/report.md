# Overview blank + Add Task 400 - fix report (Preview c38112e)

Local only. No push, no deploy. Uncommitted Stage 1.9A-H work preserved.

## Root causes (reproduced on a real local stack before fixing)

### 1. Overview blank after onboarding Skip/reload; Agenda renders

Not onboarding persistence and not roleLoading. Reproduced page error:

```
Error: cannot add `postgres_changes` callbacks for realtime:classes_realtime after `subscribe()`
  at useClasses effect
```

`useClasses()` subscribed to a fixed Supabase Realtime topic
(`classes_realtime`). Several Overview tiles mount that hook at once;
Supabase returns the already-subscribed channel for a repeated topic,
and `.on()` on it throws inside the effect. With no error boundary,
React unmounted the whole tree - blank Overview (only the skip link).
Agenda rendered because it did not crash the same way. Onboarding
itself persisted correctly once the crash was gone
(`profile_setup_completed = true` in DB, wizard not reshown on login).

### 2. Add Task UI 400 validation_failed

`AddTaskForm` sends `is_completed: false` (plus `subtasks`,
`attachments`, `recurrence_rule`). `taskBody()` mapped it to
`isCompleted`, which the strict create schema rejects (new tasks are
always uncompleted, server-set). Every UI create failed.

## Fixes

- `src/lib/realtime.ts` (new): `uniqueChannelTopic()` - every
  subscription gets a unique topic. Applied to all channel sites
  (`useClasses`, `useClassroomPosts` incl. reactions/comments,
  `usePersonalNotifications`, `useDirectMessages`).
  `useClasses` subscription is also try/catch-guarded: realtime is an
  enhancement, never a page-crash path.
- `src/components/shared/ErrorBoundary.tsx` (new): fallback with
  Try again / Reload, compact tile variant, `resetKey` so navigating
  away recovers. Wired around every Overview tile
  (`BentoDashboard`), the onboarding wizard, and the whole route tree
  (`App.tsx`, reset on pathname). A throw can no longer blank a page.
- `src/lib/api.ts`: `taskBody(input, mode)` - create allowlist strips
  `isCompleted` (patch keeps it); legacy-only fields never forwarded.
  Audited fields: `due_time: ''` → `null`, `HH:MM:SS` → `HH:MM`;
  `subject_id: 'none'/''` → `null`; blank `notes` → `null`; ISO
  datetime `due_date` → date only; title trimmed.
  `useTasks.createTask` now uses `taskBody(task, 'create')`.
- Validation field exposure, names only, never values:
  server `validationIssueFields()` (`api/_lib/validate.ts`) names
  strict-schema unknown keys (Zod reports an empty path for them);
  used by tasks/subjects/profile handlers. Client `ApiError` carries
  sanitized `issues: string[]` (plain field paths only, deduped,
  capped) and its message names the fields, e.g.
  "Please check these fields: dueDate, subjectId" - that message is
  what the existing task toasts show.
- `AgendaPage`: task list no longer blocks on the unmigrated Supabase
  classes query settling (spinner hostage); class instances appear
  when that query resolves.

## Verification (real stack, not mocks)

Scratch PostgreSQL 16 (local, synthetic), migrations 0001-0006 applied
in order, API handlers compiled and served by a local node server with
the production `dist/` build, `AUTH_EMAIL_TRANSPORT=capture`,
Playwright Chromium at 393×852 (deviceScaleFactor 2):

1. Signup → verification link read from capture outbox → verify →
   session on `/`, onboarding shown over a rendered Overview.
2. Onboarding Skip ×4 → "Let's Go" → Overview renders;
   `profile_setup_completed = true` in DB.
3. Reload → Overview renders (`04-overview-reload-393.png`),
   zero page errors.
4. Agenda → FAB → Homework → Add Task form → title + Tomorrow →
   Save → `POST /api/tasks 201`, "Task created" toast, 1 task row.
5. Reload Agenda → task visible (`09-agenda-persist-393.png`).
6. Fresh-context explicit login → Overview renders, onboarding not
   reshown, task counted (`10-login-overview-393.png`).

Assertions in `flow-log.json`: overviewRenders, onboardingPersisted,
taskCreatedApi, taskRowInDb, taskVisibleAfterReload, noPageErrors -
all true.

Known local-only noise: legacy Supabase Realtime websocket cannot
reach its host from this VM (tunnel failure in console); it no longer
crashes anything. Classes/notes/classroom tiles still read legacy
Supabase data until those features migrate - unchanged scope.

## Tests / build

- New `src/test/overview-task-fix.test.tsx` (11 tests): taskBody
  create/patch allowlists vs the real strict schemas, audited field
  normalization, ApiError issues + sanitization, server unknown-key
  naming, unique channel topics, ErrorBoundary fallback.
- `npm run typecheck` - pass (app + api).
- `npm test` - 15 files, 121 tests, all pass.
- `npm run build` - pass (typecheck + vite + PWA).

## Screenshots

`01-after-signup.png`, `02-after-login.png`, `03-after-onboarding.png`,
`04-overview-reload-393.png`, `05-agenda.png`, `06-add-task-form.png`,
`07-date-picker.png`, `08-after-save.png`, `09-agenda-persist-393.png`,
`10-login-overview-393.png`, `flow-log.json`.
