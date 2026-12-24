# Dec24 retest fails - local candidate proof

No deploy. Production unchanged. NOT VERIFIED live/Karn phone.
Mango poll collateral: recreated note - delete had no confirm, adjacent
44px icon buttons, truncated question, identical aria-labels; mis-tap /
reorder could delete wrong poll with no catch. Now confirm dialog names
exact question + vote count, target guard aborts if list changed.

## Root causes + fixes
- Skeleton centered narrow vs loaded right-offset wider: boot skeleton
  max 560px centered full viewport, DashboardSkeleton max-w-[600px];
  loaded dashboard max-w-3xl (768) px-5/md:px-8 right of 256px sidebar.
  Boot now max-width 768, md padding-left 256, left aligned;
  DashboardSkeleton max-w-3xl px-5 py-6 md:px-8 md:py-8.
  Localhost measure: 393 boot x0 w393; 1280 boot x384 w768
  (256 sidebar + centered 768 in remaining 1024). Screenshots
  reload-skeleton-393/1280.png, reload-loaded-393/1280.png
  (loaded unauthenticated is login page).
- Composer text/spinner retained: cleared only onSuccess, submit
  disabled+spinner isPending. Now clear immediately (optimistic post),
  snapshot restore on error, no pending spinner/disable.
- Reaction/bookmark rapid inconsistent delayed: serial queue sent every
  intermediate tap (select+delete/insert each). New enqueueDesired
  coalesces to final desired state only; null/false desired handled
  via has() not ??.
- Poll counts stale/wrong: client counted poll_votes rows but API owner
  filter voter_id=current user, so only own vote ever counted.
  poll_vote_counts RPC (security-definer aggregate) now used in
  My Polls/Voting/Results. Share URL /tools?poll= fixed to
  /tools/quick-poll?poll= and param handled.
- Poll My Polls stale/tabs reset: fetch seq guard, counts prune on
  delete, vote bumps refresh, tab tap no longer clears selection,
  tab+selected persist sessionStorage.
- Poll delete no confirm collateral: confirm + target guard above;
  server owner-checked poll delete, FK cascade removes votes
  (explicit vote delete has no cd_app grant - audit blocker fixed); zero-row/error = failure toast.
- Attendance stale/delete stale: no optimistic pattern. Create/update/
  delete optimistic + rollback + settle invalidation, zero-row guard,
  dialog names subject/date/status, stays open pending/failure,
  target guard, Add class "none" -> null, local date not UTC.
- Share Preview Link Not Found / code invalid / import counted failed:
  root cause envelope double-unwrap - API sent link object bare, client
  shim extracted its `data` payload, normalize lost id -> null.
  RPC now wrapped {data: result}, client unwraps 'data' in check
  (null stays null), PendingImportHandler normalizes object shape.
  Lookup functions also incremented view_count on every preview/code
  check and returned no token. Migration 0014: lookup read-only,
  returns token/share_code/created_at, security-definer increment
  only after successful import (non-owner recipient counts),
  6-digit trigger, share_code not client-writable.
  APPLY 0014 to Neon before/with deploy.
- TTS/voice removed entirely (Karn order): tool app + route entry,
  Settings Voice Feedback section, TaskDetail read-aloud button,
  useTextToSpeech hook, tts store/types deleted. User-facing grep
  tts/text-to-speech/speechSynthesis/voice feedback = 0.

## Tests
- Typecheck pass. Build pass, precache 164.
- New dec24-retest-fails 8/8. Full suite 252 pass, 2 pre-existing
  fails (api-security size, live-failures migration SQL) untouched.
