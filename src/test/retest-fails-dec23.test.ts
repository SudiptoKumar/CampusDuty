import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const read = (p: string) => readFileSync(p, "utf8");

describe("Dec 23 retest fails", () => {
  it("study room creator auto-joins server-side, member insert idempotent", () => {
    const resources = read("api/_lib/resources.ts");
    expect(resources).toContain('table === "study_room_members"');
    expect(resources).toContain("INSERT INTO public.study_room_members (room_id, user_id)");
    const hook = read("src/hooks/useStudyRooms.ts");
    expect(hook).not.toContain("from('study_room_members').insert({ room_id: data.id");
    expect(read("src/features/tools/apps/studyrooms/StudyRoomApp.tsx")).toContain("Creating...");
  });

  it("calendar event edit exists for own events", () => {
    expect(read("src/hooks/useEvents.ts")).toContain("useUpdateEvent");
    const page = read("src/features/calendar/CalendarPage.tsx");
    expect(page).toContain("EditEventSheet");
    expect(page).toContain("event.created_by === user?.id");
    expect(page).toContain("Save Changes");
  });

  it("marketplace listing edit exists for owner", () => {
    expect(read("src/hooks/useMarketplace.ts")).toContain("useUpdateListing");
    const page = read("src/features/marketplace/MarketplacePage.tsx");
    expect(page).toContain("EditListingSheet");
    expect(page).toContain("Save Changes");
  });
});

describe("study room members list ordering", () => {
  it("never orders study_room_members by created_at (joined_at instead)", () => {
    const resources = read("api/_lib/resources.ts");
    expect(resources).toContain('study_room_members: "joined_at"');
    expect(resources).toContain("NO_CREATED_AT");
  });
});
