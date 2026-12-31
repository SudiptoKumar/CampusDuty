import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { describe, expect, it, vi, beforeEach } from "vitest";

const { empty, hook } = vi.hoisted(() => ({
  empty: () => ({ data: [], isLoading: false }),
  hook: () => ({ mutate: vi.fn(), mutateAsync: vi.fn(async () => ({ id: "x" })) }),
}));
vi.mock("@/hooks/useGrades", () => ({ useGrades: empty }));
vi.mock("@/hooks/useAttendance", () => ({ useAttendance: empty }));
vi.mock("@/hooks/useHolidays", () => ({ useHolidays: empty }));
vi.mock("@/hooks/useTeachers", () => ({ useTeachers: empty }));
vi.mock("@/hooks/useSubjects", () => ({ useSubjects: empty }));
vi.mock("@/hooks/useTerms", () => ({ useTerms: empty, useCreateTerm: hook, useDeleteTerm: hook }));
vi.mock("@/hooks/useTasks", () => ({ useTasks: empty }));
vi.mock("@/hooks/useClasses", () => ({ useClasses: empty }));
vi.mock("@/features/auth/AuthProvider", () => ({
  useAuth: () => ({ user: { email: "a@b.c" }, signOut: vi.fn(async () => {}) }),
}));

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  GradesScreen, SubjectsScreen, SettingsScreen, QuickOpen, Onboarding, type ScreenCtx,
} from "@/twin/TwinScreens";

const ctx = (over: Partial<ScreenCtx> = {}): ScreenCtx => ({
  phone: true, sample: true, notify: vi.fn(), openForm: vi.fn(), go: vi.fn(),
  mode: "light", setMode: vi.fn(), appearance: "light", ...over,
});
const wrap = (ui: React.ReactNode) =>
  render(<QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>);

describe("twin stage5 screens", () => {
  beforeEach(() => cleanup());

  it("grades sample list and new grade form opens", () => {
    const c = ctx();
    wrap(<GradesScreen {...c} />);
    expect(screen.getByText("Weighted average")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "New Grade" }));
    expect(c.openForm).toHaveBeenCalledWith({ kind: "grade" });
  });

  it("subjects cards open edit form", () => {
    const c = ctx();
    wrap(<SubjectsScreen {...c} />);
    fireEvent.click(screen.getByText("Strategic Management"));
    expect(c.openForm).toHaveBeenCalledWith(expect.objectContaining({ kind: "subject" }));
  });

  it("settings root navigates, theme page sets mode", () => {
    const c = ctx();
    const { unmount } = wrap(<SettingsScreen {...c} page="" />);
    fireEvent.click(screen.getByText("Theme"));
    expect(c.go).toHaveBeenCalledWith("/settings?page=theme");
    unmount(); cleanup();
    wrap(<SettingsScreen {...c} page="theme" />);
    fireEvent.click(screen.getByRole("button", { name: /Dark/ }));
    expect(c.setMode).toHaveBeenCalledWith("dark");
  });

  it("quick open search filters and picks action", () => {
    const openForm = vi.fn(); const onClose = vi.fn();
    wrap(<QuickOpen open phone sample onClose={onClose} go={vi.fn()}
      openForm={openForm} notify={vi.fn()} />);
    fireEvent.change(screen.getByPlaceholderText(/Search subjects/), { target: { value: "holiday" } });
    fireEvent.click(screen.getByText("New Holiday"));
    expect(openForm).toHaveBeenCalledWith(expect.objectContaining({ kind: "holiday" }));
    expect(onClose).toHaveBeenCalled();
  });

  it("onboarding steps to finish", () => {
    const onClose = vi.fn(); const notify = vi.fn();
    wrap(<Onboarding open onClose={onClose} notify={notify} />);
    fireEvent.click(screen.getByRole("button", { name: "Let's Start" }));
    expect(screen.getByLabelText("Planner name")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    fireEvent.click(screen.getByRole("button", { name: "Start Planning" }));
    expect(onClose).toHaveBeenCalled();
    expect(localStorage.getItem("cd-twin-onboarded")).toBe("1");
  });
});
