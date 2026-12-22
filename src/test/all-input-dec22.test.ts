// Round 1 all-input fix: generic Neon resources + compat shim.
import { describe, expect, it, vi, afterEach } from "vitest";
import { cleanRow, cleanFilters, RESOURCES } from "../../api/_lib/resources";
import { profilePatchSchema } from "../../api/_lib/validate";
import { supabase, profilePatchBody } from "@/integrations/supabase/client";

const UID = "11111111-1111-1111-1111-111111111111";
afterEach(() => vi.unstubAllGlobals());

describe("generic resources", () => {
  it("covers every input table", () => {
    for (const t of ["teachers","classes","notes","attendance","grades","classroom_posts",
      "post_comments","polls","poll_votes","campus_events","marketplace_listings",
      "tutor_profiles","study_rooms","expenses","shared_links","terms","goals"]) {
      expect(RESOURCES[t], t).toBeTruthy();
    }
  });
  it("forces owner, drops unknown + client user_id", () => {
    const row = cleanRow("teachers", { first_name: "A", last_name: "B", user_id: "evil", hack: 1 }, UID);
    expect(row).toEqual({ first_name: "A", last_name: "B", user_id: UID });
  });
  it("rejects non-uuid foreign keys (Firebase UID bug)", () => {
    const row = cleanRow("classes", { subject_id: "firebaseUid123", day: 1 }, UID);
    expect(row).toEqual({ error: ["subject_id"] });
  });
  it("filters allowlist only", () => {
    expect(cleanFilters("notes", [{ col: "title", op: "eq", val: "x" },
      { col: "password", op: "eq", val: "y" }, { col: "title", op: "drop", val: 1 }]))
      .toEqual([{ col: "title", op: "eq", val: "x" }]);
  });
});

describe("profile all fields", () => {
  it("schema accepts every edit-sheet field + avatar data url", () => {
    const parsed = profilePatchSchema.safeParse({
      name: "Alex", username: "alex", headline: "Student", bio: "hi",
      faculty: "FBA", semester: 5, classId: "FBA-5", regNumber: "2021-1",
      bloodGroup: "O+", location: "Patuakhali", department: "Finance",
      university: "PSTU", phone: "01", website: "https://example.com",
      skills: ["Excel"], socialLinks: { github: "alex" },
      avatarUrl: "data:image/jpeg;base64,AAAA", showBio: false,
    });
    expect(parsed.success).toBe(true);
  });
  it("snake updates map to camel, nothing not-migrated", () => {
    expect(profilePatchBody({ bio: "x", class_id: "A", social_links: {}, show_bio: true, email: "e" }))
      .toEqual({ bio: "x", classId: "A", socialLinks: {}, showBio: true });
  });
});

describe("compat shim routes to Neon resources", () => {
  it("teacher insert posts single-segment /api/resources?table=teachers", async () => {
    const fetchMock = vi.fn(async (_url: string) => new Response(
      JSON.stringify({ rows: [{ id: "t1", first_name: "A" }] }),
      { status: 201, headers: { "Content-Type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);
    const { data, error } = await supabase.from("teachers")
      .insert({ first_name: "A", last_name: "B", user_id: "firebase-uid" }).select().single();
    expect(error).toBeNull();
    expect(data.first_name).toBe("A");
    expect(String(fetchMock.mock.calls[0][0])).toBe("/api/resources?table=teachers");
  });
  it("notes list filters encoded", async () => {
    const fetchMock = vi.fn(async (_url: string) => new Response(JSON.stringify({ rows: [] }),
      { headers: { "Content-Type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);
    await supabase.from("notes").select("*").eq("user_id", UID).order("created_at", { ascending: false });
    expect(String(fetchMock.mock.calls[0][0])).toContain("/api/resources?table=notes&filters=");
  });
});
