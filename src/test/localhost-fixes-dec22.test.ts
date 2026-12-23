import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { rateLimitPolicy } from "../../api/_lib/guard";
import { rateLimit, resetRateLimits } from "../../api/_lib/ratelimit";
import { createProfileSaveQueue } from "@/hooks/profileSaveQueue";

const req = (method: string, url: string, headers: Record<string, string> = {}) =>
  ({ method, url, headers } as never);

describe("rate limit policy", () => {
  it("burst navigation reads do not 429", () => {
    resetRateLimits();
    const r = req("GET", "/api/profile", { authorization: "Bearer token-a", "x-forwarded-for": "1.2.3.4" });
    const policy = rateLimitPolicy(r);
    expect(policy.limit).toBeGreaterThanOrEqual(600);
    for (let i = 0; i < 300; i++) expect(rateLimit(policy.key, policy.limit).allowed).toBe(true);
  });
  it("per-user keys: one user burst does not block another on same IP", () => {
    const a = rateLimitPolicy(req("GET", "/api/profile", { authorization: "Bearer a", "x-forwarded-for": "1.2.3.4" }));
    const b = rateLimitPolicy(req("GET", "/api/profile", { authorization: "Bearer b", "x-forwarded-for": "1.2.3.4" }));
    expect(a.key).not.toBe(b.key);
    expect(a.key).not.toContain("Bearer");
  });
  it("writes tighter than reads, auth strictest IP-keyed, abuse still limited", () => {
    resetRateLimits();
    const write = rateLimitPolicy(req("PATCH", "/api/profile", { authorization: "Bearer a" }));
    const auth = rateLimitPolicy(req("POST", "/api/auth/sign-in/email", { "x-forwarded-for": "1.2.3.4" }));
    expect(write.limit).toBeLessThan(600);
    expect(auth.limit).toBe(30);
    let last = true;
    for (let i = 0; i < 40; i++) last = rateLimit(auth.key, auth.limit).allowed;
    expect(last).toBe(false);
  });
});

describe("profile save queue", () => {
  it("burst fill merges, sequential, last bio wins", async () => {
    vi.useFakeTimers();
    const sent: Record<string, unknown>[] = [];
    let release: (() => void) | null = null;
    const queue = createProfileSaveQueue(async (updates) => {
      sent.push({ ...updates });
      if (sent.length === 1) await new Promise<void>((r) => { release = r; });
      return updates;
    }, 300);
    const p1 = queue.enqueue({ name: "Alex" });
    const p2 = queue.enqueue({ bio: "first" });
    const p3 = queue.enqueue({ bio: "final bio", faculty: "CSE" });
    await vi.advanceTimersByTimeAsync(300);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toEqual({ name: "Alex", bio: "final bio", faculty: "CSE" });
    release!();
    await Promise.all([p1, p2, p3]);
    // Second burst while first in flight queues behind it.
    const p4 = queue.enqueue({ bio: "second burst" });
    await vi.advanceTimersByTimeAsync(300);
    await p4;
    expect(sent[1]).toEqual({ bio: "second burst" });
    vi.useRealTimers();
  });
});

describe("study room members + post label + skeletons", () => {
  const read = (p: string) => readFileSync(p, "utf8");
  it("members list not owner-filtered, migration allows member select + self join", () => {
    expect(read("api/_lib/resources.ts")).toContain("study_room_members: { owner: \"user_id\", publicRead: true");
    const mig = read("db/migrations/0012_study_room_members.sql");
    expect(mig).toContain("cd_study_room_members_select");
    expect(mig).toContain("user_id = cd_private.current_user_id()");
  });
  it("everyone post labeled Everyone, restricted labeled Admins only", () => {
    const card = read("src/features/classroom/components/PostCard.tsx");
    expect(card).toContain("post.visibility !== 'everyone'");
    expect(card).toContain("'Admins only' : 'Everyone'");
  });
  it("grades/calendar skeleton immediate, no spinner-only blank", () => {
    for (const p of ["src/features/grades/GradesPage.tsx", "src/features/calendar/CalendarPage.tsx"]) {
      const s = read(p);
      expect(s).toContain("animate-pulse");
      expect(s).not.toContain("min-h-[50vh]");
    }
  });
});
