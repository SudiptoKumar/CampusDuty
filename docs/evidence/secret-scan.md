# Campus Duty - full git history secret scan (redacted)

Date: 2026-12-20. Branch: `feature/neon-foundation` (local only).
Scope: every commit reachable from all local refs (`main`,
`feature/neon-foundation`, `origin/main`) in this clone. No values,
matched lines, or partial secrets are recorded here - counts, types,
and file paths only. Nothing was pushed, deployed, or rotated.

## Method

- `git rev-list --all`: 12 commits, first 2026-09-29, last 2026-12-19
  (author dates). `git rev-list --objects --all`: 545 path-bearing
  objects, 528 distinct paths.
- Each unique blob was read once via `git cat-file`: 539 text blobs
  scanned; 6 blobs skipped as binary or over 3 MB (lockfile/binary
  assets). Commit messages were also pattern-checked: 0 matches.
- Patterns: JWT (`eyJ…` three-part), Postgres URL with password,
  `service_role` mentions, Supabase `sbp_` keys, OpenAI-style `sk-`,
  AWS `AKIA…`, GitHub tokens, private-key headers, quoted
  api-key/secret/password/token assignments, literal Bearer tokens,
  Neon/`DATABASE_URL=postgres…` strings.
- The one JWT found was classified by decoding only its `role` claim
  in-memory; the token itself was never printed or copied.

## Results (counts only)

- JWT: 1 match, in 1 blob, file `.env`. Role claim: `anon`
  (publishable/anon key, not `service_role`).
- Postgres URL with password: 0. Neon URL / `DATABASE_URL`: 0.
- Supabase `sbp_` secret key: 0. OpenAI `sk-`: 0. AWS `AKIA`: 0.
  GitHub token: 0. Private-key header: 0.
- Quoted generic secret assignment: 0. Literal Bearer token: 0.
- `service_role` text mentions: 13 matches in 7 blobs, files
  `README.md`, `supabase/functions/cleanup-messages/index.ts`,
  `supabase/functions/publish-scheduled-posts/index.ts`. These are
  environment-variable *names* read at runtime
  (`SUPABASE_SERVICE_ROLE_KEY`, `CRON_SECRET`), not values - no
  service-role JWT exists anywhere in history.

## `.env` in history

- `.env` appears in exactly 1 blob version, touched by 1 commit.
  Variable names only: `VITE_SUPABASE_PROJECT_ID`,
  `VITE_SUPABASE_PUBLISHABLE_KEY`, `VITE_SUPABASE_URL` - the same
  three names as `.env.example` (1 blob version). No server-only or
  service-role variable name is present.
- Stage 1 already untracks `.env` in the working tree
  (`git rm --cached`, staged deletion). The historical blob remains
  in history until a history rewrite, which is Karn's decision and
  was not done here.
- Risk assessment: the committed key is the publishable anon key,
  designed to ship in the browser bundle; exposure is through RLS
  policy correctness, not key secrecy. Rotation/rewrite is still
  Karn's call; no rotation was performed.

## NOT VERIFIED

- The 6 skipped binary/large blobs were not pattern-scanned.
- Secrets split across lines, encoded, or in formats outside the
  pattern list would not match; this is a pattern scan, not proof
  of absence.
- Whether the same `.env` exists in any other clone/fork, and
  whether Supabase-side logs show misuse: not checked (no account
  access used, by design).
