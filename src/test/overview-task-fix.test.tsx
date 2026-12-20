// Overview blank + Add Task 400 regressions (Preview c38112e):
// - taskBody create allowlist must not send isCompleted (strict
//   create schema rejects it); patch keeps it.
// - ApiError carries server validation field names (never values) so
//   the toast can name the field.
// - Realtime channel topics are unique per subscription (a shared
//   topic made .on() throw and blanked the Overview).
// - ErrorBoundary shows a fallback instead of a blank page.
import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { apiFetch, ApiError, sanitizeIssueFields, taskBody } from "@/lib/api";
import { uniqueChannelTopic } from "@/lib/realtime";
import { ErrorBoundary } from "@/components/shared/ErrorBoundary";
import {
  taskCreateSchema,
  taskPatchSchema,
  validationIssueFields,
} from "../../api/_lib/validate";

const addTaskFormPayload = {
  title: "  Read chapter 4  ",
  subject_id: null,
  due_date: "2026-12-21",
  due_time: null,
  type: "homework",
  priority: "medium",
  notes: null,
  is_completed: false,
  subtasks: [],
  attachments: [],
  recurrence_rule: null,
};

describe("taskBody create/patch allowlists", () => {
  it("create strips isCompleted and legacy-only fields, passes strict schema", () => {
    const body = taskBody(addTaskFormPayload, "create");
    expect(body).not.toHaveProperty("isCompleted");
    expect(body).not.toHaveProperty("subtasks");
    expect(body).not.toHaveProperty("attachments");
    expect(body).not.toHaveProperty("recurrence_rule");
    expect(body.title).toBe("Read chapter 4");
    expect(taskCreateSchema.safeParse(body).success).toBe(true);
  });

  it("the old create body (with isCompleted) is exactly what the schema rejects", () => {
    const oldBody = taskBody(addTaskFormPayload, "patch");
    const parsed = taskCreateSchema.safeParse(oldBody);
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(validationIssueFields(parsed.error)).toContain("isCompleted");
    }
  });

  it("patch keeps isCompleted and passes strict patch schema", () => {
    const body = taskBody({ is_completed: true }, "patch");
    expect(body).toEqual({ isCompleted: true });
    expect(taskPatchSchema.safeParse(body).success).toBe(true);
    // Default mode is patch (existing callers unchanged).
    expect(taskBody({ is_completed: false })).toEqual({ isCompleted: false });
  });

  it("audited fields: due_time/subject/notes empty values become null", () => {
    const body = taskBody(
      {
        title: "x",
        due_date: "2026-12-21T00:00:00.000Z",
        due_time: "",
        subject_id: "none",
        notes: "   ",
      },
      "create",
    );
    expect(body).toEqual({
      title: "x",
      dueDate: "2026-12-21",
      dueTime: null,
      subjectId: null,
      notes: null,
    });
    expect(taskCreateSchema.safeParse(body).success).toBe(true);
  });

  it("due_time with seconds normalizes to HH:MM; real subject/notes pass through", () => {
    const subjectId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const body = taskBody(
      { due_time: "14:30:00", subject_id: subjectId, notes: "bring book" },
      "create",
    );
    expect(body).toEqual({ dueTime: "14:30", subjectId, notes: "bring book" });
  });
});

describe("ApiError validation issues (field names only)", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("apiFetch carries issues[] and the message names fields, no values", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({ error: "validation_failed", issues: ["dueDate", "subjectId"] }),
          { status: 400, headers: { "Content-Type": "application/json" } },
        ),
      ),
    );
    const err = (await apiFetch("/api/tasks", { body: {} }).catch(
      (e: unknown) => e,
    )) as ApiError;
    expect(err).toBeInstanceOf(ApiError);
    expect(err.status).toBe(400);
    expect(err.code).toBe("validation_failed");
    expect(err.issues).toEqual(["dueDate", "subjectId"]);
    expect(err.message).toContain("dueDate");
    expect(err.message).toContain("subjectId");
  });

  it("sanitizeIssueFields drops values, empties, duplicates and non-strings", () => {
    expect(
      sanitizeIssueFields([
        "dueDate",
        "",
        "dueDate",
        "title=secret value",
        "a b",
        42,
        null,
        { field: "notes" },
        "profile.name",
      ]),
    ).toEqual(["dueDate", "profile.name"]);
    expect(sanitizeIssueFields(undefined)).toEqual([]);
    expect(sanitizeIssueFields("dueDate")).toEqual([]);
  });

  it("validation_failed without usable issues keeps the generic message", () => {
    const err = new ApiError(400, "validation_failed", ["", "x=y"]);
    expect(err.issues).toEqual([]);
    expect(err.message).toBe("Request failed (400): validation_failed");
  });

  it("server names unknown keys instead of an empty path", () => {
    const parsed = taskCreateSchema.safeParse({
      title: "x",
      dueDate: "2026-12-21",
      isCompleted: false,
      userId: "spoof",
    });
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      const fields = validationIssueFields(parsed.error);
      expect(fields).toContain("isCompleted");
      expect(fields).toContain("userId");
      expect(fields).not.toContain("");
    }
  });
});

describe("realtime channel topics", () => {
  it("every subscription gets a unique topic", () => {
    const topics = new Set(
      Array.from({ length: 50 }, () => uniqueChannelTopic("classes_realtime")),
    );
    expect(topics.size).toBe(50);
    for (const topic of topics) expect(topic.startsWith("classes_realtime-")).toBe(true);
  });
});

describe("ErrorBoundary", () => {
  it("a throwing tile shows a fallback, never blank; siblings survive", () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    function Boom(): never {
      throw new Error("cannot add postgres_changes callbacks after subscribe()");
    }
    render(
      <div>
        <ErrorBoundary compact label="Weekly Overview">
          <Boom />
        </ErrorBoundary>
        <p>Agenda still here</p>
      </div>,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("Weekly Overview could not load");
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
    expect(screen.getByText("Agenda still here")).toBeInTheDocument();
    consoleError.mockRestore();
  });
});
