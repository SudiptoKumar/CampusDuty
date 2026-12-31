import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
const { mut } = vi.hoisted(() => ({ mut: () => ({ mutate: vi.fn(), mutateAsync: vi.fn(async () => ({ id: "x" })) }) }));
vi.mock("@/hooks/useTasks", () => ({ useTasks: () => ({ data: [], isLoading: false }),
  useCreateTask: mut, useUpdateTask: mut, useToggleTaskComplete: mut, useDeleteTask: mut }));
vi.mock("@/hooks/useClasses", () => ({ useClasses: () => ({ data: [], isLoading: false }), useCreateClass: mut, useUpdateClass: mut, useDeleteClass: mut }));
vi.mock("@/hooks/useSubjects", () => ({ useSubjects: () => ({ data: [], isLoading: false }), useCreateSubject: mut, useUpdateSubject: mut, useDeleteSubject: mut }));
vi.mock("@/hooks/useTeachers", () => ({ useTeachers: () => ({ data: [] }), useCreateTeacher: mut, useUpdateTeacher: mut, useDeleteTeacher: mut }));
vi.mock("@/hooks/useTerms", () => ({ useTerms: () => ({ data: [] }),
  useCreateTerm: () => ({ mutate: vi.fn() }), useDeleteTerm: () => ({ mutate: vi.fn() }) }));
vi.mock("@/hooks/useGrades", () => ({ useGrades: () => ({ data: [] }), useCreateGrade: mut, useUpdateGrade: mut, useDeleteGrade: mut }));
vi.mock("@/hooks/useAttendance", () => ({ useAttendance: () => ({ data: [] }), useCreateAttendance: mut, useUpdateAttendance: mut, useDeleteAttendance: mut }));
vi.mock("@/hooks/useHolidays", () => ({ useHolidays: () => ({ data: [] }), useCreateHoliday: mut, useUpdateHoliday: mut, useDeleteHoliday: mut }));
vi.mock("@/hooks/useClassTeachers", () => ({ useSetClassTeachers: mut, useClassTeachers: () => ({ data: [] }) }));
vi.mock("@/features/auth/AuthProvider", () => ({ useAuth: () => ({ user: { email: "a@b.c" } }) }));
import TwinApp from "@/twin/TwinApp";
const show = (section: never, url: string) => render(<MemoryRouter initialEntries={[url]}><TwinApp section={section} sample /></MemoryRouter>);
describe("twin stage3 core", () => {
  it("upcoming list/board + new task dialog", async () => {
    show("upcoming" as never, "/twin-preview?section=upcoming");
    expect(screen.getByText(/Today · Thursday, Dec 31/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Board" }));
    expect(screen.getByText("Cost")).toBeTruthy();
    fireEvent.click(screen.getAllByRole("button", { name: /New Task/ })[0]);
    expect(await screen.findByRole("dialog", {}, { timeout: 15000 })).toBeTruthy();
  }, 30000);
  it("calendar agenda/month/week", () => {
    const { unmount } = show("calendar" as never, "/twin-preview?section=calendar&view=agenda");
    expect(screen.getByText("Show Previous Days")).toBeTruthy();
    expect(screen.getByText("Strategic CR-5")).toBeTruthy(); unmount();
    const m = show("calendar" as never, "/twin-preview?section=calendar&view=month");
    expect(screen.getByRole("button", { name: /Thursday, December 31/ })).toBeTruthy(); m.unmount();
    show("calendar" as never, "/twin-preview?section=calendar&view=week");
    expect(screen.getAllByText("7 AM")[0]).toBeTruthy();
  }, 30000);
  it("timetable week/month and browse", () => {
    const { unmount } = show("timetable" as never, "/twin-preview?section=timetable&view=week");
    expect(screen.getByLabelText("Timetable")).toBeTruthy();
    expect(screen.getByText("Set Up Your Timetable")).toBeTruthy(); unmount();
    const b = show("browse" as never, "/twin-preview?section=browse");
    // PC browse redirects to Upcoming List (reference)
    expect(screen.getAllByText("My Planner")[0]).toBeTruthy();
    expect(screen.getByText("Business")).toBeTruthy(); b.unmount();
  }, 30000);
});
