// 2026-12-22 round 2: Settings lag, TTS switch never flipped,
// privacy switches disabled/slow, faculty/semester/blood not clearable.
// Root causes: useUpdateProfile had no optimistic update (every control
// waited for PATCH + invalidate refetch), the TTS switch was controlled
// by profile.theme, and privacy switches were disabled while any save
// was pending.
import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { applyProfileUpdate, revertProfileUpdate } from "@/hooks/profileOptimistic";
import {
  NONE_VALUE,
  clearableSelectValue,
  nullableFromSelect,
} from "@/features/profile/components/clearableSelect";
import { profilePatchBody } from "@/integrations/supabase/client";
import { profilePatchSchema } from "../../api/_lib/validate";

const mutate = vi.fn();
const profile = {
  theme: "dark",
  primary_color: "#5F6AF7",
  start_of_week: 1,
  show_weekends: false,
  default_class_duration: 90,
  class_alert_minutes: 5,
  show_bio: true,
  show_email: false,
};

vi.mock("@/features/auth/AuthProvider", () => ({
  useAuth: () => ({ signOut: vi.fn(), user: { id: "u1" } }),
}));
vi.mock("@/hooks/useProfile", () => ({
  useProfile: () => ({ data: profile, isLoading: false, error: null, refetch: vi.fn() }),
  // isPending true: a save is in flight the whole time.
  useUpdateProfile: () => ({ mutate, isPending: true }),
}));
vi.mock("@/features/settings/ShareDataSheet", () => ({ ShareDataSheet: () => null }));
vi.mock("@/features/settings/ExportImportSheet", () => ({ ExportImportSheet: () => null }));

import { SettingsPage } from "@/features/settings/SettingsPage";
import { ProfilePrivacySettings } from "@/features/profile/components/ProfilePrivacySettings";

beforeEach(() => {
  localStorage.clear();
  mutate.mockClear();
});

describe("optimistic profile update", () => {
  it("flips the cached value immediately, including clearing to null", () => {
    const prev = { show_bio: true, faculty: "FBA", semester: 5, blood_group: "O+" };
    const next = applyProfileUpdate(prev, {
      show_bio: false, faculty: null, semester: null, blood_group: null,
    });
    expect(next).toEqual({ show_bio: false, faculty: null, semester: null, blood_group: null });
    expect(prev.show_bio).toBe(true);
  });

  it("does not optimistically apply server-ignored keys (email)", () => {
    const next = applyProfileUpdate({ email: "a@b.c" }, { email: "x@y.z" });
    expect(next).toEqual({ email: "a@b.c" });
  });

  it("error revert restores only keys still at the optimistic value", () => {
    const prev = { show_bio: true, show_email: false };
    // show_bio was toggled again after the failed save; show_email was not.
    const current = { show_bio: true, show_email: true };
    const reverted = revertProfileUpdate(current, prev, { show_bio: false, show_email: true });
    expect(reverted).toEqual({ show_bio: true, show_email: false });
  });
});

describe("clearable faculty/semester/blood selects", () => {
  it("None sentinel maps to null, real values pass through", () => {
    expect(nullableFromSelect(NONE_VALUE)).toBeNull();
    expect(nullableFromSelect("FBA")).toBe("FBA");
    expect(clearableSelectValue(null)).toBe(NONE_VALUE);
    expect(clearableSelectValue(undefined)).toBe(NONE_VALUE);
    expect(clearableSelectValue(5)).toBe("5");
    expect(clearableSelectValue("O+")).toBe("O+");
  });

  it("null clears survive the patch body and server schema", () => {
    const body = profilePatchBody({ faculty: null, semester: null, blood_group: null });
    expect(body).toEqual({ faculty: null, semester: null, bloodGroup: null });
    expect(profilePatchSchema.safeParse(body).success).toBe(true);
  });
});

describe("TTS switch", () => {
  it("flips on tap and persists to localStorage", () => {
    render(
      <MemoryRouter>
        <SettingsPage />
      </MemoryRouter>,
    );
    const tts = screen.getByRole("switch", { name: "Text-to-Speech" });
    expect(tts).toHaveAttribute("aria-checked", "true");
    fireEvent.click(tts);
    expect(tts).toHaveAttribute("aria-checked", "false");
    expect(localStorage.getItem("campus-duty-tts-enabled")).toBe("false");
    fireEvent.click(tts);
    expect(tts).toHaveAttribute("aria-checked", "true");
    expect(localStorage.getItem("campus-duty-tts-enabled")).toBe("true");
  });

  it("starts off when localStorage says disabled", () => {
    localStorage.setItem("campus-duty-tts-enabled", "false");
    render(
      <MemoryRouter>
        <SettingsPage />
      </MemoryRouter>,
    );
    expect(screen.getByRole("switch", { name: "Text-to-Speech" }))
      .toHaveAttribute("aria-checked", "false");
  });
});

describe("privacy switches", () => {
  it("stay enabled and tappable while a save is pending", () => {
    render(<ProfilePrivacySettings />);
    const bio = screen.getByRole("switch", { name: "Bio" });
    expect(bio).not.toBeDisabled();
    fireEvent.click(bio);
    expect(mutate).toHaveBeenCalledWith({ show_bio: false });
  });
});
