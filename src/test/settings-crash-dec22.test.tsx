// 2026-12-22 live: Settings error boundary for Alex after fd02e61.
// API profile row is the Drizzle subset in api/_lib/db.ts; it had no
// start_of_week/default_class_duration/primary_color/show_weekends,
// mapProfile added no defaults, SettingsPage called .toString() on
// undefined start_of_week and threw during render.
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { mapProfile } from "@/lib/api";
import { profilePatchSchema } from "../../api/_lib/validate";

// Exact live /api/profile shape before the fix (Drizzle subset).
const apiProfileRow = {
  id: "11111111-1111-4111-8111-111111111111",
  userId: "22222222-2222-4222-8222-222222222222",
  name: "Alex Parker",
  avatarUrl: null,
  email: "parkerlovealex@gmail.com",
  username: null,
  faculty: null,
  semester: null,
  profileSetupCompleted: true,
  classAlertMinutes: 15,
  visitStreak: 0,
  totalVisits: 0,
  theme: "dark",
  isShadowBanned: false,
  isSoftDeleted: false,
  createdAt: "2026-12-20T00:00:00.000Z",
  updatedAt: "2026-12-20T00:00:00.000Z",
};

vi.mock("@/features/auth/AuthProvider", () => ({
  useAuth: () => ({ signOut: vi.fn(), user: { id: apiProfileRow.userId } }),
}));
vi.mock("@/hooks/useProfile", () => ({
  useProfile: () => ({
    data: mapProfile({ ...apiProfileRow }),
    isLoading: false,
    error: null,
    refetch: vi.fn(),
  }),
  useUpdateProfile: () => ({ mutate: vi.fn() }),
}));
vi.mock("@/features/settings/ShareDataSheet", () => ({
  ShareDataSheet: () => null,
}));
vi.mock("@/features/settings/ExportImportSheet", () => ({
  ExportImportSheet: () => null,
}));

import { SettingsPage } from "@/features/settings/SettingsPage";

describe("Settings crash dec22", () => {
  it("mapProfile supplies Settings fields with DB defaults", () => {
    const profile = mapProfile({ ...apiProfileRow });
    expect(profile.start_of_week).toBe(1);
    expect(profile.default_class_duration).toBe(90);
    expect(profile.primary_color).toBe("#5F6AF7");
    expect(profile.show_weekends).toBe(false);
    expect(profile.class_alert_minutes).toBe(15);
  });

  it("mapProfile keeps real Settings values from API", () => {
    const profile = mapProfile({
      ...apiProfileRow,
      startOfWeek: 0,
      defaultClassDuration: 60,
      primaryColor: "#22C55E",
      showWeekends: true,
    });
    expect(profile.start_of_week).toBe(0);
    expect(profile.default_class_duration).toBe(60);
    expect(profile.primary_color).toBe("#22C55E");
    expect(profile.show_weekends).toBe(true);
  });

  it("SettingsPage renders with live API profile shape, no throw", () => {
    render(
      <MemoryRouter>
        <SettingsPage />
      </MemoryRouter>,
    );
    expect(screen.getByText("Start of Week")).toBeTruthy();
    expect(screen.getByText("Default Class Duration")).toBeTruthy();
    expect(screen.getByText("Class Alert Time")).toBeTruthy();
  });

  it("profile patch schema accepts every Settings save field", () => {
    for (const body of [
      { theme: "light" },
      { primaryColor: "#22C55E" },
      { startOfWeek: 0 },
      { showWeekends: true },
      { defaultClassDuration: 60 },
      { classAlertMinutes: 10 },
    ]) {
      expect(profilePatchSchema.safeParse(body).success).toBe(true);
    }
    expect(profilePatchSchema.safeParse({ startOfWeek: 3 }).success).toBe(false);
    expect(profilePatchSchema.safeParse({ primaryColor: "green" }).success).toBe(false);
  });
});
