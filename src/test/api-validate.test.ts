import { describe, expect, it } from "vitest";
import {
  profilePatchSchema,
  taskCreateSchema,
  taskPatchSchema,
  uuidSchema,
} from "../../api/_lib/validate";

// Stage 1.3 Zod 4 regression: strict objects, UUID, sizes, defaults,
// optional/nullable, error behaviour must match Zod 3 contract.
describe("API schemas (Zod)", () => {
  it("profile patch: strict, at-least-one, url + size limits", () => {
    expect(profilePatchSchema.parse({ name: "  Karn  " })).toEqual({ name: "Karn" });
    expect(profilePatchSchema.safeParse({}).success).toBe(false);
    expect(profilePatchSchema.safeParse({ role: "admin" }).success).toBe(false);
    expect(profilePatchSchema.safeParse({ userId: "x" }).success).toBe(false);
    expect(profilePatchSchema.safeParse({ avatarUrl: "not-a-url" }).success).toBe(false);
    expect(profilePatchSchema.safeParse({ name: "x".repeat(121) }).success).toBe(false);
    expect(profilePatchSchema.parse({ avatarUrl: null })).toEqual({ avatarUrl: null });
  });
  it("task create: defaults, strict, uuid subject, date/time formats", () => {
    const parsed = taskCreateSchema.parse({ title: "Read", dueDate: "2026-12-21" });
    expect(parsed.type).toBe("homework");
    expect(parsed.priority).toBe("medium");
    expect(taskCreateSchema.safeParse({ title: "x", dueDate: "21-12-2026" }).success).toBe(false);
    expect(taskCreateSchema.safeParse({ title: "x", dueDate: "2026-12-21", subjectId: "nope" }).success).toBe(false);
    expect(
      taskCreateSchema.parse({
        title: "x",
        dueDate: "2026-12-21",
        subjectId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        notes: null,
      }).subjectId,
    ).toBe("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa");
    expect(taskCreateSchema.safeParse({ title: "x", dueDate: "2026-12-21", userId: "spoof" }).success).toBe(false);
  });
  it("task patch partial + uuid schema", () => {
    expect(taskPatchSchema.parse({ isCompleted: true })).toEqual({ isCompleted: true });
    expect(taskPatchSchema.safeParse({}).success).toBe(false);
    expect(uuidSchema.safeParse("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa").success).toBe(true);
    expect(uuidSchema.safeParse("not-uuid").success).toBe(false);
  });
});
