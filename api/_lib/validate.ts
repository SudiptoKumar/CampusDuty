import { z } from "zod";

/**
 * Validation field names for the client, never values. A strict-schema
 * unknown key reports an empty path in Zod, so its key name is taken
 * from the unrecognized_keys issue instead - otherwise the client can
 * only say "validation_failed" without naming the offending field.
 */
export function validationIssueFields(error: z.ZodError): string[] {
  const fields: string[] = [];
  for (const issue of error.issues) {
    const path = issue.path.map(String).join(".");
    if (path) {
      if (!fields.includes(path)) fields.push(path);
    } else if (issue.code === "unrecognized_keys") {
      for (const key of issue.keys) {
        if (!fields.includes(key)) fields.push(key);
      }
    }
  }
  return fields;
}

// Zod 4 (Stage 1.3). Note: Zod 4 .partial() keeps .default() values,
// so taskPatchSchema is spelled out without defaults - an empty patch
// must fail and a patch must never silently reset type/priority.
export const profilePatchSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    avatarUrl: z.url().max(2048).nullable().optional(),
    theme: z.enum(["light", "dark", "system"]).optional(),
    primaryColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
    startOfWeek: z.union([z.literal(0), z.literal(1)]).optional(),
    showWeekends: z.boolean().optional(),
    defaultClassDuration: z.union([
      z.literal(45), z.literal(60), z.literal(90), z.literal(120),
    ]).optional(),
    classAlertMinutes: z.union([
      z.literal(5), z.literal(10), z.literal(15), z.literal(30),
    ]).optional(),
    profileSetupCompleted: z.boolean().optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: "At least one field is required.",
  });

const taskFields = {
  title: z.string().trim().min(1).max(240),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  dueTime: z
    .string()
    .regex(/^\d{2}:\d{2}(:\d{2})?$/)
    .nullable()
    .optional(),
  subjectId: z.uuid().nullable().optional(),
  notes: z.string().max(4000).nullable().optional(),
};

export const taskCreateSchema = z
  .object({
    ...taskFields,
    type: z
      .enum(["homework", "exam", "assignment", "reminder"])
      .default("homework"),
    priority: z.enum(["low", "medium", "high"]).default("medium"),
  })
  .strict();

export const taskPatchSchema = z
  .object({
    title: taskFields.title.optional(),
    dueDate: taskFields.dueDate.optional(),
    dueTime: taskFields.dueTime,
    subjectId: taskFields.subjectId,
    notes: taskFields.notes,
    type: z.enum(["homework", "exam", "assignment", "reminder"]).optional(),
    priority: z.enum(["low", "medium", "high"]).optional(),
    isCompleted: z.boolean().optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: "At least one field is required.",
  });

export const uuidSchema = z.uuid();

const subjectFields = {
  name: z.string().trim().min(1).max(160),
  color: z.string().trim().min(1).max(32).optional(),
  room: z.string().trim().max(80).nullable().optional(),
  icon: z.string().trim().max(80).nullable().optional(),
  teacherId: z.uuid().nullable().optional(),
};
export const subjectCreateSchema = z.object(subjectFields).strict();
export const subjectPatchSchema = z
  .object({
    name: subjectFields.name.optional(),
    color: subjectFields.color,
    room: subjectFields.room,
    icon: subjectFields.icon,
    teacherId: subjectFields.teacherId,
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: "At least one field is required." });
