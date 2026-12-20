# Distributed rate-limit strategy (Stage 1.2, documented, not live)

Current: in-memory fixed window per Vercel instance (api/_lib/ratelimit.ts).
Honest limit: many instances = many buckets, resets on cold start.
Defence in depth only, not a quota.

Later stage (before public API reliance), bounded Postgres limiter in
Neon, no paid service:
- Table rate_limit_buckets(key_hash text, window_start timestamptz,
  count int, primary key (key_hash, window_start)). Key = SHA-256 of
  user id or IP + route class; never store raw IP/email.
- One atomic upsert per request:
  INSERT ... ON CONFLICT (key_hash, window_start)
  DO UPDATE SET count = rate_limit_buckets.count + 1 RETURNING count.
  Reject 429 + Retry-After when count exceeds the route budget.
- Budgets: auth/session 60/min, reads 120/min, writes 30/min per user;
  unauthenticated 30/min per IP hash.
- Bounded growth: delete windows older than 2 window lengths in the
  same transaction at most once per minute (advisory lock), plus a
  hard cap check; table stays O(active keys x 2).
- Fail mode: if the limiter query fails, fall back to in-memory limit
  and log; never fail open unlimited, never block health checks.
- cd_runtime gets INSERT/UPDATE/SELECT/DELETE on this table only via
  cd_app grant added in that stage's migration; no RLS identity needed
  because rows carry no user data, only hashes.
