// Round2 local fix subset: flashcards Good crash, subject teachers
// edit failure, task repeat not persisted, task share no feedback.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { taskBody, mapTask } from "@/lib/api";
import { taskCreateSchema, taskPatchSchema } from "../../api/_lib/validate";
import { cleanRow, resourceInsert } from "../../api/_lib/resources";
import { planSubjectTeacherSync } from "@/hooks/useSubjectTeachers";
import { copyText, shareText } from "@/lib/share";
import StudyView from "@/features/tools/apps/flashcards/StudyView";
import { useFlashcardStore } from "@/features/tools/apps/flashcards/useFlashcardStore";
import type { Deck } from "@/features/tools/apps/flashcards/types";

const UID = "11111111-1111-1111-1111-111111111111";
const SID = "22222222-2222-4222-8222-222222222222";
const TID = "33333333-3333-4333-8333-333333333333";
const TID2 = "44444444-4444-4444-8444-444444444444";

describe("task repeat persists create + patch", () => {
  it("taskBody forwards recurrence_rule in create mode (was patch-only)", () => {
    const body = taskBody(
      { title: "Lab", due_date: "2026-12-23", recurrence_rule: "weekly" },
      "create",
    );
    expect(body.recurrenceRule).toBe("weekly");
    expect(taskCreateSchema.safeParse(body).success).toBe(true);
    const parsed = taskCreateSchema.parse(body);
    expect(parsed.recurrenceRule).toBe("weekly");
  });

  it("create with no repeat sends null and still passes strict schema", () => {
    const body = taskBody(
      { title: "Lab", due_date: "2026-12-23", recurrence_rule: null, is_completed: false },
      "create",
    );
    expect(body).not.toHaveProperty("isCompleted");
    expect(body.recurrenceRule).toBeNull();
    expect(taskCreateSchema.safeParse(body).success).toBe(true);
  });

  it("patch forwards repeat and clearing it", () => {
    expect(taskBody({ recurrence_rule: "daily" }, "patch")).toEqual({ recurrenceRule: "daily" });
    expect(taskBody({ recurrence_rule: null }, "patch")).toEqual({ recurrenceRule: null });
    expect(taskPatchSchema.safeParse({ recurrenceRule: "monthly" }).success).toBe(true);
    expect(taskPatchSchema.safeParse({ recurrenceRule: null }).success).toBe(true);
  });

  it("mapTask surfaces recurrenceRule from API row", () => {
    expect(mapTask({ recurrenceRule: "weekly" }).recurrence_rule).toBe("weekly");
    expect(mapTask({}).recurrence_rule).toBeNull();
  });
});

describe("subject teachers sync plan", () => {
  it("unchanged selection is a no-op (no delete-all + reinsert)", () => {
    const plan = planSubjectTeacherSync(
      [{ id: "row1", teacher_id: TID }],
      [TID],
    );
    expect(plan.toInsert).toEqual([]);
    expect(plan.toDeleteIds).toEqual([]);
  });

  it("dedupes desired ids and diffs add/remove", () => {
    const plan = planSubjectTeacherSync(
      [{ id: "row1", teacher_id: TID }, { id: "row2", teacher_id: TID2 }],
      [TID2, TID2, SID],
    );
    expect(plan.toInsert).toEqual([SID]);
    expect(plan.toDeleteIds).toEqual(["row1"]);
  });

  it("cleanRow keeps subject/teacher ids and forces owner", () => {
    expect(cleanRow("subject_teachers",
      { subject_id: SID, teacher_id: TID, user_id: "evil" }, UID))
      .toEqual({ subject_id: SID, teacher_id: TID, user_id: UID });
  });

  it("junction insert is conflict-safe (duplicate pair cannot 500 the save)", async () => {
    const captured: unknown[] = [];
    const tx = {
      execute: vi.fn(async (q: unknown) => { captured.push(q); return { rows: [] }; }),
    };
    await resourceInsert(tx as never, "subject_teachers", UID,
      [{ subject_id: SID, teacher_id: TID, user_id: UID }]);
    expect(JSON.stringify(captured[0])).toContain("ON CONFLICT DO NOTHING");
  });
});

describe("share/copy feedback outcomes", () => {
  it("native share success", async () => {
    const share = vi.fn(async () => undefined);
    await expect(shareText("T", "body", { share })).resolves.toBe("shared");
    expect(share).toHaveBeenCalledWith({ title: "T", text: "body" });
  });

  it("share failure (non-cancel) falls back to clipboard", async () => {
    const share = vi.fn(async () => { throw new Error("denied"); });
    const clipboardWrite = vi.fn(async () => undefined);
    await expect(shareText("T", "body", { share, clipboardWrite })).resolves.toBe("copied");
    expect(clipboardWrite).toHaveBeenCalledWith("body");
  });

  it("user cancelling share sheet does not silently copy", async () => {
    const abort = new Error("cancelled"); abort.name = "AbortError";
    const clipboardWrite = vi.fn(async () => undefined);
    await expect(shareText("T", "body", {
      share: async () => { throw abort; }, clipboardWrite,
    })).resolves.toBe("cancelled");
    expect(clipboardWrite).not.toHaveBeenCalled();
  });

  it("no share + clipboard denied falls back to legacy copy", async () => {
    await expect(shareText("T", "body", {
      clipboardWrite: async () => { throw new Error("denied"); },
      legacyCopy: () => true,
    })).resolves.toBe("copied");
  });

  it("everything failing reports failed, never throws", async () => {
    await expect(shareText("T", "body", {
      share: async () => { throw new Error("no"); },
      clipboardWrite: async () => { throw new Error("no"); },
      legacyCopy: () => false,
    })).resolves.toBe("failed");
    await expect(copyText("body", {
      clipboardWrite: async () => { throw new Error("no"); },
      legacyCopy: () => { throw new Error("no"); },
    })).resolves.toBe(false);
  });
});

function deckWith(cards: number): Deck {
  const today = new Date().toISOString().slice(0, 10);
  return {
    id: "deck1", name: "Bio", category: "General", color: "red",
    description: "", lastStudied: null, createdAt: today,
    cards: Array.from({ length: cards }, (_, i) => ({
      id: `card${i + 1}`, front: `Q${i + 1}`, back: `A${i + 1}`, tags: [],
      mastery: "new" as const, ease: 2.5, interval: 0,
      nextReview: today, lastReviewed: null,
    })),
  };
}

describe("flashcards rating Good", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it("Good on first of two due cards advances to second, does not complete/crash", () => {
    useFlashcardStore.setState({ decks: [deckWith(2)], sessions: [], studyDeckId: "deck1" });
    render(<StudyView />);
    fireEvent.click(screen.getByText("Q1"));
    fireEvent.click(screen.getByText("Good"));
    act(() => { vi.advanceTimersByTime(200); });
    expect(screen.getByText("Q2")).toBeInTheDocument();
    expect(screen.queryByText("Session Complete!")).toBeNull();
    expect(useFlashcardStore.getState().sessions).toHaveLength(0);
  });

  it("Good on last card completes once, session recorded exactly once", () => {
    useFlashcardStore.setState({ decks: [deckWith(1)], sessions: [], studyDeckId: "deck1" });
    const { rerender } = render(<StudyView />);
    fireEvent.click(screen.getByText("Q1"));
    fireEvent.click(screen.getByText("Good"));
    act(() => { vi.advanceTimersByTime(200); });
    expect(screen.getByText("Session Complete!")).toBeInTheDocument();
    expect(useFlashcardStore.getState().sessions).toHaveLength(1);
    expect(useFlashcardStore.getState().sessions[0]).toMatchObject({
      deckId: "deck1", cardsStudied: 1, correctCount: 1,
    });
    rerender(<StudyView />);
    act(() => { vi.advanceTimersByTime(200); });
    expect(useFlashcardStore.getState().sessions).toHaveLength(1);
  });
});
