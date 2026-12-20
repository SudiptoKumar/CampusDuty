// Simple in-memory fixed-window limiter. Honest limits: per-instance
// only (Vercel may run many instances), resets on cold start, no
// cross-instance coordination. Defence in depth, not a quota system.
const buckets = new Map<string, { count: number; resetAt: number }>();
export function rateLimit(key: string, limit = 60, windowMs = 60_000, now = Date.now()): { allowed: boolean; remaining: number; retryAfterSec: number } {
  const b = buckets.get(key);
  if (!b || b.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, remaining: limit - 1, retryAfterSec: 0 };
  }
  b.count += 1;
  if (b.count > limit) return { allowed: false, remaining: 0, retryAfterSec: Math.ceil((b.resetAt - now) / 1000) };
  return { allowed: true, remaining: limit - b.count, retryAfterSec: 0 };
}
export function resetRateLimits(): void { buckets.clear(); }
