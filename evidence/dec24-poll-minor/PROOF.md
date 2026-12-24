# Dec24 minor poll fails - local candidate proof

No deploy. NOT VERIFIED live/Karn phone.
Screenshots: localhost Vite, mocked API fixtures, phone 393,
real components. Script: shots.mjs.

## Fixes
- My Polls misleading empty 0, no loading: polls state started
  as [] so first paint showed Total Polls 0 / Total Votes 0 /
  "No polls yet" before fetch resolved, and a failed fetch left
  the same 0 empty state. Now loading state from first paint:
  hero counts "…", skeleton rows, "Loading polls…"; vote counts
  "…" while counting; failure shows "Polls could not load" +
  Try again retry, hero "-", never 0.
  Screenshots my-polls-loading-393.png (delayed fixture),
  my-polls-loaded-393.png (1 poll after resolve).
- Vote tab on live screen did not navigate: live/share screen
  renders inside the Vote tab (activeTab vote + livePoll), so
  tapping Vote set the same tab and nothing changed; leaving to
  another tab kept livePoll, trapping Vote on return. Now
  handleTabChange clears livePoll on any tab tap and preserves
  the poll as selectedPoll into the voting screen; created/
  shared poll is selected immediately; live screen also has a
  "Vote now" button. Screenshot poll-live-393.png then
  vote-after-live-393.png (Vote tab tap reaches voting screen,
  options + Submit Vote).

## Tests
- New dec24-poll-minor-fails 4/4.
- Poll regression set 19/19 (minor + remaining + retest;
  retest tab expectation updated to handleTabChange).
- Typecheck pass (in build). Build pass, precache 164.
