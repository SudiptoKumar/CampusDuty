# Dec24 remaining live fails - local candidate proof

No deploy. Production unchanged. NOT VERIFIED live/Karn phone.
Screenshots: localhost build, mocked API fixtures, phone 393,
real components (not replicas).

## Root causes + fixes
- Poll control absent composer/menu despite earlier fix: earlier
  fix only added Create inside the Quick Poll tool (MyPollsView
  hero/empty + tab). Classroom composer and nav had no poll entry.
  Now: Poll button always visible in collapsed composer and in
  expanded toolbar, both to /tools/quick-poll?create=1 (QuickPollApp
  opens create tab); Quick Poll entry in mobile drawer + sidebar.
  /tools exact-match active fix stops double highlight.
  Screenshot classroom-poll-composer-393.png shows Poll row.
- Attendance page first load error + Overview stale 0%:
  AttendancePage ignored isError, so a failed first fetch rendered
  as "0 records" empty state with no recovery; spinner only.
  Overview rendered 0% while attendance was still loading/errored,
  and the query served stale cache (30s staleTime) on mount.
  Now: error state with Try again, skeleton loading, safe date
  (bad date cannot crash page), attendance query staleTime 0 +
  refetchOnMount always + retry 2 backoff for transient
  auth/bootstrap race, Overview shows — / Loading (incl. cached-empty + fetching) / Could not
  load + Try again instead of stale 0%.
  Screenshot attendance-loaded-393.png (1 record, 100%),
  overview-attendance-393.png.
- Timetable More options inert: button had aria-label only, no
  onClick/menu. Now DropdownMenu: Add class (/timetable/add),
  Go to today, Subjects, Teachers, Attendance, 44px trigger and 44px menu items.
  Screenshot timetable-more-menu-393.png shows open menu.

## Tests
- New dec24-remaining-fails 7/7.
- Full suite 259 pass, 2 pre-existing fails (api-security size,
  live-failures migration SQL) untouched.
- Typecheck pass. Build pass, precache 164.
