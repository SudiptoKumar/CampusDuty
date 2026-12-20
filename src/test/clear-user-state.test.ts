import { describe, expect, it, vi, beforeEach } from "vitest";
import { clearUserState, LEGACY_PRIVATE_CACHES } from "../lib/clearUserState";

describe("clearUserState (A logout, B offline)", () => {
  beforeEach(() => { localStorage.clear(); sessionStorage.clear(); });
  it("removes user data, keeps theme, deletes private caches", async () => {
    localStorage.setItem("campus-duty-storage", "user-a-tasks");
    localStorage.setItem("campus-duty-primary-color", "#123456");
    localStorage.setItem("campus-duty-theme", "dark");
    localStorage.setItem("sb-proj-auth-token", "token-a");
    sessionStorage.setItem("x", "y");
    const deleted: string[] = [];
    vi.stubGlobal("caches", {
      keys: async () => [...LEGACY_PRIVATE_CACHES, "workbox-precache-v2"],
      delete: async (n: string) => { deleted.push(n); return true; },
    });
    await clearUserState();
    expect(localStorage.getItem("campus-duty-storage")).toBeNull();
    expect(localStorage.getItem("sb-proj-auth-token")).toBeNull();
    expect(localStorage.getItem("campus-duty-theme")).toBe("dark");
    expect(sessionStorage.length).toBe(0);
    expect(deleted).toEqual(expect.arrayContaining([...LEGACY_PRIVATE_CACHES]));
    expect(deleted).not.toContain("workbox-precache-v2");
    vi.unstubAllGlobals();
  });
});
