# Campus Duty - design remediation register

Date: 2026-12-20. Branch: `feature/neon-foundation` (local only, not pushed,
not deployed). Audit: `scripts/design-audit/design-audit.mjs`.

- New mode (`node scripts/design-audit/design-audit.mjs`): checks the 16
  Stage 1 foundation files, exit 1 on any violation. Result at register
  time: **16 files, 0 violations, exit 0**.
- Legacy mode (`node scripts/design-audit/design-audit.mjs --legacy`):
  scans all of `src/`, reports counts, always exit 0. Baseline only -
  legacy features are remediated one by one in their own stages, never
  mass-edited.

## Legacy baseline counts (2026-12-20 run, 374 files under `src/`)

Counting method: line rules count flagged **lines** (two arbitrary values on
one line count once); whole-text heuristics (`inline-colour-style`,
`icon-size`, `touch-target`, `icon-only-button`) count flagged **matches**.
Rules overlap on purpose - e.g. `rounded-[9px]` counts under both
`arbitrary-value` and `untokenized-radius-shadow` - so counts must never be
summed into a single "total violations" figure. Each rule is a separate
remediation lens.

| Rule | Legacy count | What it flags |
| --- | ---: | --- |
| arbitrary-value | 538 | Tailwind arbitrary values (`p-[13px]`, `text-[15px]`, `w-[...]`, arbitrary properties) |
| hsl-rgb-colour | 302 | `hsl(`/`hsla(`/`rgb(`/`rgba(` literals outside tokens |
| inline-colour-style | 214 | `style={{ ... }}` blocks mentioning color/background/borderColor/fill/stroke |
| hex-outside-tokens | 133 | Hex colours outside `src/styles/tokens.css` |
| icon-only-button | 118 | Icon-only `<button>`/`<Button>` with no aria-label/aria-labelledby/title and no text (heuristic) |
| transition-all | 103 | `transition: all` / `transition-all` |
| emoji-icon | 94 | Emoji-range characters used in source |
| gradient | 90 | `linear-gradient` / `radial-gradient` / `bg-gradient` |
| console | 79 | `console.log/debug/warn/error(` |
| glass-blur | 69 | `backdrop-blur` / `backdrop-filter` |
| touch-target | 64 | Button/link opening tags sized below 44px (heuristic, see limits) |
| banned-word | 28 | unlock / elevate / seamless / cutting-edge / revolutionary / game-changer |
| untokenized-radius-shadow | 21 | `rounded-[...]`, `shadow-[...]`, literal `border-radius`/`box-shadow` values |
| todo-stub | 1 | TODO / FIXME / "not implemented" |
| non-lucide-icon | 0 | Imports from react-icons/@heroicons/@mui/icons and similar - none found; legacy already uses lucide-react |
| icon-size | 0 | Lucide `size={n}` outside 16/20/24 - none found (the `size={44..160}` hits in legacy are charts/avatars/QR, not Lucide icons) |

Note: the Stage 0 baseline recorded 371 files; the count is 374 here
because Stage 1 foundation files under `src/` (styles, clearUserState) are
now part of the tree. They contribute 0 violations.

### Heuristic limits (known, documented in the audit header)

- `touch-target`: reads the opening tag's class list only. It does not
  compute padding, line-height, or parent sizing, so a padded `h-8` button
  is flagged for human review, and a text-only button with no height class
  is not flagged even if it renders under 44px.
- `icon-only-button`: children must be Lucide-imported or `*Icon`
  components with no visible text and no `{expression}` child; sr-only text
  counts as a name. Dynamically composed children and names supplied by a
  wrapper component are not seen.
- `icon-size`: only `size={n}` on components imported from lucide-react in
  the same file. Sizing via className (`h-4 w-4`) is not checked.
- `inline-colour-style`: only inline `style={{ ... }}` literals. A style
  object built in a variable first is not seen.

## Contrast (computed from `src/styles/tokens.css`, both themes)

Printed by the audit in both modes, PASS/FAIL against WCAG 4.5:1 for normal
text. Contrast is currently **report-only** (never changes the exit code):
token values are owned by the foundation stage, and a FAIL below is a
remediation item here, not a reason to block unrelated new files. Once the
FAILs are fixed, contrast should become gating in new mode.

| Theme | Pair | Colours | Ratio | 4.5:1 |
| --- | --- | --- | ---: | --- |
| light | text/background | #171717 on #fafafa | 17.18:1 | PASS |
| light | text/surface | #171717 on #ffffff | 17.93:1 | PASS |
| light | text-muted/background | #525252 on #fafafa | 7.49:1 | PASS |
| light | accent-foreground/accent | #ffffff on #e85d3d | 3.46:1 | **FAIL** |
| light | success/background | #15803d on #fafafa | 4.81:1 | PASS |
| light | warning/background | #b45309 on #fafafa | 4.81:1 | PASS |
| light | error/background | #b91c1c on #fafafa | 6.20:1 | PASS |
| light | info/background | #1d4ed8 on #fafafa | 6.42:1 | PASS |
| dark | text/background | #fafafa on #121212 | 17.95:1 | PASS |
| dark | text/surface | #fafafa on #262626 | 14.50:1 | PASS |
| dark | text-muted/background | #d4d4d4 on #121212 | 12.64:1 | PASS |
| dark | accent-foreground/accent | #ffffff on #f0734f | 2.89:1 | **FAIL** |
| dark | success/background | #15803d on #121212 | 3.74:1 | **FAIL** |
| dark | warning/background | #b45309 on #121212 | 3.73:1 | **FAIL** |
| dark | error/background | #b91c1c on #121212 | 2.90:1 | **FAIL** |
| dark | info/background | #1d4ed8 on #121212 | 2.80:1 | **FAIL** |

Remediation required before accent/semantic tokens carry normal-size text:

- Accent: white text on the coral accent fails in both themes (dark fails
  even the 3:1 large-text bar). Fix by darkening the accent used behind
  text, or pairing it with a dark foreground - a token decision for the
  foundation owner, not a per-component workaround.
- Semantic colours have no dark-theme variants in tokens.css, so the
  light-theme values sit on the dark background and fail. Add lighter
  dark-theme `--cd-success/warning/error/info` overrides under
  `:root:not(.light)`.

## Zero-new rule

From Stage 1 onward, no new design debt:

1. Every file created or touched in a stage must pass the new-mode rules
   (all rules above, including arbitrary-value, hsl/rgb/inline colour,
   untokenized radius/shadow, Lucide-only icons at 16/20/24, 44px targets,
   accessible names). Add each such file to the audit's new-files list in
   the same change.
2. A stage that remediates a feature moves that feature's files into the
   new-files list and must leave them at 0 violations - not "fewer".
3. Legacy counts may only go down between stages. If a legacy count rises,
   the stage introduced debt and does not pass, whatever else it shipped.
4. Literal colour/radius/shadow values live only in
   `src/styles/tokens.css`. New components consume `--cd-*` tokens.
5. Contrast FAILs above block using accent/semantic tokens for
   normal-size text until the tokens are fixed; they do not block other
   work.

## Remediation order (per feature stage)

One feature per stage, in this order; each stage clears that feature's
share of every rule above and re-runs both audit modes as evidence.
Shared primitives go early because every feature inherits them.

1. **Auth + app shell** (`src/features/auth`, `src/components/layout`,
   `index.html`): includes the zoom fix and Math.random accent fix below,
   font self-hosting, gradient/glass/emoji removal on login/signup/import.
2. **UI primitives** (`src/components/ui`, `src/components/shared`):
   button/dialog/input touch targets, icon-only names, radius/shadow
   tokens, transition-all. Every later feature inherits these fixes.
3. **Dashboard** (largest feature, 46 files): arbitrary values, inline
   colour styles, chart colours onto tokens.
4. **Agenda, calendar, timetable**: dense grids - arbitrary spacing/type
   onto the 4px/type scales, touch targets on day/time cells.
5. **Subjects, teachers**: forms and lists; hex/hsl literals onto tokens.
6. **Attendance, grades**: semantic colour use - depends on the dark-theme
   semantic token fix above.
7. **Classroom, announcements**: post composer, inline styles, emoji icons.
8. **Profile, settings, onboarding**: icon-only buttons, touch targets,
   banned words in copy.
9. **Admin**: tables, console statements, banned words.
10. **Remaining features** (notes, exam-mode, marketplace, notifications,
    recordings, tools, whats-new, import): same zero-new bar; tools/games
    keep their functional `Math.random` (dice, games) - only design use of
    randomness is banned.
11. **Legacy CSS retirement**: once no feature references the shadcn HSL
    variables, delete them from `src/index.css`; legacy mode should then
    report 0 across all rules and can be retired.

## Font situation

- `index.html` loads **Hind Siliguri** (400/600/700) from the Google Fonts
  CDN (`fonts.googleapis.com`). This is a third-party request on every
  load, blocks a strict CSP, and breaks offline/PWA use.
- No font files exist in the repo: `public/` contains only
  `_redirects`, `apple-touch-icon.png`, `placeholder.svg`,
  `pwa-192x192.png`, `pwa-512x512.png`, `robots.txt` - no `.woff2`,
  `.woff`, `.ttf`, or `.otf` anywhere checked, and no `@font-face` in
  `src/`. The token stack in `tokens.css` already names Hind Siliguri as a
  fallback after system fonts, so self-hosting needs no token change.
- Self-host plan (auth/shell stage): download the Hind Siliguri woff2
  subsets actually used (latin + bengali, weights 400/600/700; OFL
  licence), place under `public/fonts/`, declare `@font-face` with
  `font-display: swap` in the global stylesheet, preload the primary
  weight, remove the Google Fonts `<link>` tags from `index.html`, and
  verify with the network panel that no `fonts.googleapis.com` /
  `fonts.gstatic.com` request remains. Then CSP can use `font-src 'self'`.

## Known items owned by the parent (not fixed here)

- **Zoom restriction**: `index.html` viewport sets
  `maximum-scale=1.0, user-scalable=no`, disabling pinch zoom - a WCAG
  failure. Parent is fixing; verify after the fix that neither attribute
  remains and 200% zoom works on login.
- **Math.random accent**: login, signup, and import pick a random accent
  colour per load (`PALETTE[Math.floor(Math.random() * PALETTE.length)]`
  in `src/features/auth/LoginPage.tsx`,
  `src/features/auth/SignupPage.tsx`, `src/features/import/ImportPage.tsx`),
  so brand colour is unstable between loads and its contrast can never be
  certified. Parent is fixing (single token accent). Related design
  randomness to clear in their stages: random logo animation in
  `src/components/shared/BrandAnimations.tsx` and random HSL goal colour
  in `src/hooks/useGoals.ts`. Functional randomness (dice, games, IDs) is
  not a design violation.


## Stage 1.1 fixes applied after this register was written
- Contrast: tokens fixed (light accent #c2410c white 5.18:1; dark accent
  foreground #171717 6.21:1; dark semantic variants added). All 16 pairs
  PASS; contrast is now gating in new mode.
- Zoom restriction removed from index.html viewport.
- Google Fonts CDN removed; system stack fallback (Bangla via device
  font). Self-hosted Hind Siliguri remains NOT VERIFIED (no font files
  in repo, licence/subset step pending).
- Math.random accent fixed to PALETTE[0] in Login/Signup/Import.
- Liquid CDN inline script removed (CSP); static token surface.
