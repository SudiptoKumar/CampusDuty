# Post reload + retest fails proof Dec23 local candidate

No deploy, no push, no commit. Production e0ec394 unchanged. NOT VERIFIED live/Karn phone.

## Post reload design
- Before: inline splash -> AuthLoading splash -> DashboardSkeleton rendering splash again; hardcoded light colors; stats bar mounted after counts (layout shift); entrance animation replayed on temp-to-server id; truncation measured after paint.
- After: inline skeleton rows in index.html with dark scheme, real DashboardSkeleton, fixed-height stats/action bars, layout-effect truncation, no entrance replay. Screenshot 1-reload-skeleton-393.png shows logo + 3 skeleton cards under throttled network; 2-after-load-393.png login settled.
- Optimistic plumbing src/lib/optimistic.ts: cancel+snapshot, rollback guarded against older tap clobbering newer, per-item serial queue, settle invalidation returned. QueryClient staleTime 30s gc 10m retry 1/0.
- Reaction one-per-user replace, bookmark rapid toggle serial, delete first tap optimistic, zero-row update/delete now error+rollback, menu onSelect, EditPostSheet re-sync on open, pin desired-state.
- Optimistic lists: post/comment, subject, teacher, task, note, grade, marketplace, calendar event, share link.

## Discoverability/forms
- Poll: Create Poll button hero+empty, tab renamed.
- Exam: Agenda type selector, Calendar create/edit Exam option.
- Attendance/Grades in mobile drawer, Mark Attendance empty-state action, menu visible 44px labelled.
- Tools label (was Mini Store), Study Rooms direct menu, sub-route active state, search synonyms.
- TTS: empty voice list no longer unsupported, default voice fallback, watchdog 5s idle only, canceled ignored, same-origin fallback.
- Share Generate: parallel fetch, errors surfaced, 20s timeout, Generating state.
- Preview Import root cause: Neon RPC returns object, client read array [0]; normalizeSharedLink object/array, Preview real anchor.
- Calendar edit: normalizeTimeInput ISO/AM-PM, re-seed on open, untouched blank preserves stored time.
- Subjects overflow min-w-0 wrap, agenda titles 2-line wrap.

## Tests
- Typecheck pass.
- Targeted vitest 4 files 46/46 pass (post-reload-cache 23, post-card-layout 3, discoverability-forms 16, retest-fails 4).
- Full suite earlier: 245 pass, 2 pre-existing fails untouched (api-security size, live-failures migration SQL).
- Vite build pass precache 171, skeleton in dist/index.html.
