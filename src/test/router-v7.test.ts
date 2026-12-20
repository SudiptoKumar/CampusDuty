import { describe, expect, it } from "vitest";
import { matchPath } from "react-router-dom";

// Stage 1.4: react-router 7.18.8 fixes GHSA-x8j4-g9rr-8j87 (matchPath
// trailing-slash ReDoS), so the Stage 1.3 pathname guard was removed.
// These cases pin the behaviour the guard used to bound.
describe("react-router v7 matchPath", () => {
  it("matches dynamic and splat routes", () => {
    expect(matchPath("/u/:username", "/u/karn")?.params.username).toBe("karn");
    expect(matchPath("/u/:username/p/:slug", "/u/karn/p/hello")?.params.slug).toBe("hello");
    expect(matchPath("*", "/no/such/route")).not.toBeNull();
  });

  it("handles long trailing-slash paths without pathological slowdown", () => {
    const path = "/login" + "/".repeat(5000);
    const start = performance.now();
    const result = matchPath("/login", path);
    const elapsed = performance.now() - start;
    expect(result?.pathnameBase).toBe("/login");
    expect(elapsed).toBeLessThan(1000);
  });

  it("handles encoded params", () => {
    expect(matchPath("/u/:username", "/u/test%20user")?.params.username).toBe("test%20user");
  });
});
