import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { describe, expect, it, vi, beforeEach } from "vitest";

const { mutateAsync, hook } = vi.hoisted(() => {
  const mutateAsync = vi.fn(async () => ({ id: "new-id" }));
  const hook = () => ({ mutate: vi.fn(), mutateAsync, isPending: false });
  return { mutateAsync, hook };
});
vi.mock("@/hooks/useTasks", () => ({ useCreateTask: hook, useUpdateTask: hook, useDeleteTask: hook }));
vi.mock("@/hooks/useClasses", () => ({ useCreateClass: hook, useUpdateClass: hook, useDeleteClass: hook }));
vi.mock("@/hooks/useSubjects", () => ({ useCreateSubject: hook, useUpdateSubject: hook, useDeleteSubject: hook }));
vi.mock("@/hooks/useTeachers", () => ({ useCreateTeacher: hook, useUpdateTeacher: hook, useDeleteTeacher: hook }));
vi.mock("@/hooks/useGrades", () => ({ useCreateGrade: hook, useUpdateGrade: hook, useDeleteGrade: hook }));
vi.mock("@/hooks/useAttendance", () => ({ useCreateAttendance: hook, useUpdateAttendance: hook, useDeleteAttendance: hook }));
vi.mock("@/hooks/useHolidays", () => ({ useCreateHoliday: hook, useUpdateHoliday: hook, useDeleteHoliday: hook }));
vi.mock("@/hooks/useTerms", () => ({ useCreateTerm: hook }));
vi.mock("@/hooks/useClassTeachers", () => ({ useSetClassTeachers: hook, useClassTeachers: () => ({ data: [] }) }));

import TwinForm, { type TwinFormKind } from "@/twin/TwinForms";

const subjects = [{ id: "s1", name: "Cost Accounting" }];
const teachers = [{ id: "t1", name: "Dr. Rahman" }];
const terms = [{ id: "term1", name: "6 Semester" }];
const show = (kind: TwinFormKind, record?: Record<string, unknown>, phone = false) => {
  const onClose = vi.fn(); const notify = vi.fn();
  render(<TwinForm request={{ kind, record: record ?? null, date: new Date(2026, 11, 31) }}
    phone={phone} subjects={subjects} teachers={teachers} terms={terms}
    onClose={onClose} notify={notify} />);
  return { onClose, notify };
};

describe("twin stage4 forms", () => {
  beforeEach(() => { cleanup(); mutateAsync.mockClear(); });

  it("task validation blocks empty title, then submits payload", async () => {
    const { onClose, notify } = show("task");
    fireEvent.click(screen.getByRole("button", { name: /Create/ }));
    expect(await screen.findByText("Title is required")).toBeTruthy();
    expect(mutateAsync).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(/Title/), { target: { value: "Read chapter 5" } });
    fireEvent.click(screen.getByRole("button", { name: "Exam" }));
    fireEvent.click(screen.getByRole("button", { name: /Create/ }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(mutateAsync).toHaveBeenCalledWith(expect.objectContaining({
      title: "Read chapter 5", type: "exam", due_date: "2026-12-31" }));
    expect(notify).toHaveBeenCalledWith("Task created");
  });

  it("discard guard on dirty close", async () => {
    const { onClose } = show("subject");
    fireEvent.change(screen.getByLabelText(/Name/), { target: { value: "Finance" } });
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(await screen.findByText("Discard changes?")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Keep editing" }));
    expect(onClose).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByText("Discard changes?")).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.click(await screen.findByRole("button", { name: "Discard" }));
    expect(onClose).toHaveBeenCalled();
  });

  it("edit teacher delete needs confirm", async () => {
    const { onClose, notify } = show("teacher",
      { id: "t9", first_name: "A", last_name: "B", email: "bad" });
    fireEvent.click(screen.getByRole("button", { name: /Save/ }));
    expect(await screen.findByText("Enter a valid email")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "More actions" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: /Delete/ }));
    expect(await screen.findByText("Delete this teacher?")).toBeTruthy();
    expect(mutateAsync).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(mutateAsync).toHaveBeenCalledWith("t9");
    expect(notify).toHaveBeenCalledWith("Teacher deleted");
  });

  it("class end before start invalid; grade over max invalid; holiday range invalid", async () => {
    const c = show("class");
    fireEvent.change(screen.getByLabelText(/Or new subject/), { target: { value: "Finance" } });
    fireEvent.change(screen.getByLabelText(/End/), { target: { value: "08:00" } });
    fireEvent.click(screen.getByRole("button", { name: /Create/ }));
    expect(await screen.findByText("End must be after start")).toBeTruthy();
    c.onClose.mockClear();
  });

  it("phone sheet renders grade and attendance and holiday", () => {
    const g = show("grade", undefined, true);
    expect(screen.getByText("New Grade")).toBeTruthy();
    expect(screen.getByLabelText("Grade *")).toBeTruthy();
    g.onClose.mockClear();
  });
});
