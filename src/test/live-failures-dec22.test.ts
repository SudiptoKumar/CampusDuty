// 2026-12-22 live failures: Alex Google sign-in Overview 503
// not_configured, Profile blank, Settings endless spinner.
// Root cause: migration 0009 resolve_firebase_user RETURNS
// TABLE(user_id) made unqualified profiles.user_id ambiguous in
// the display-name UPDATE; linking an existing profile threw.
// Fixed by qualifying prof.user_id/prof.name (0009 + 0010).
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { apiFetch, ApiError } from "@/lib/api";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("resolve_firebase_user migration has no ambiguous user_id", () => {
  // 0009 is applied history; 0010 is the corrective migration.
  for (const file of [
    "db/migrations/0010_firebase_resolve_ambiguous_user_id.sql",
  ]) {
    it(file, () => {
      const sql = readFileSync(file, "utf8");
      expect(sql).not.toMatch(/WHERE user_id = existing_uid/);
      expect(sql.match(/prof\.user_id = existing_uid/g)).toHaveLength(2);
    });
  }
});

describe("apiFetch surfaces missing dependency names", () => {
  it("503 not_configured keeps the missing name for diagnosis", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            error: "not_configured",
            missing: ["db:cd_private.resolve_firebase_user"],
          }),
          { status: 503, headers: { "Content-Type": "application/json" } },
        ),
      ),
    );
    const err = (await apiFetch("/api/profile").catch(
      (e: unknown) => e,
    )) as ApiError;
    expect(err).toBeInstanceOf(ApiError);
    expect(err.status).toBe(503);
    expect(err.missing).toEqual(["db_cd_private.resolve_firebase_user"]);
    expect(err.message).toContain("resolve_firebase_user");
  });
});

describe("Profile/Settings honest error, Sidebar nav", () => {
  it("Profile does not return blank null on error", () => {
    const src = readFileSync("src/features/profile/ProfilePage.tsx", "utf8");
    expect(src).not.toContain("if (!profile) return null");
    expect(src).toContain("Profile could not load");
  });
  it("Settings does not spin forever without profile", () => {
    const src = readFileSync("src/features/settings/SettingsPage.tsx", "utf8");
    expect(src).not.toContain("isLoading || !profile");
    expect(src).toContain("Settings could not load");
  });
  it("Sidebar links Attendance and Grades routes", () => {
    const src = readFileSync("src/components/layout/Sidebar.tsx", "utf8");
    expect(src).toContain("path: '/attendance'");
    expect(src).toContain("path: '/grades'");
  });
});
