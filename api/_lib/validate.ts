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
    avatarUrl: z.string().max(400_000).nullable().optional()
      .refine((v) => v == null || v.startsWith("data:image/") || /^https?:\/\//.test(v), { message: "avatar" }),
    username: z.string().trim().max(40).nullable().optional(),
    headline: z.string().trim().max(160).nullable().optional(),
    bio: z.string().max(2000).nullable().optional(),
    faculty: z.enum(["Agriculture","CSE","FBA","Fisheries","ESDM","NFS","LLA"]).nullable().optional(),
    semester: z.number().int().min(1).max(12).nullable().optional(),
    classId: z.string().trim().max(40).nullable().optional(),
    regNumber: z.string().trim().max(40).nullable().optional(),
    bloodGroup: z.string().trim().max(10).nullable().optional(),
    location: z.string().trim().max(120).nullable().optional(),
    department: z.string().trim().max(120).nullable().optional(),
    university: z.string().trim().max(160).nullable().optional(),
    phone: z.string().trim().max(30).nullable().optional(),
    website: z.string().trim().max(300).nullable().optional(),
    skills: z.array(z.string().max(60)).max(50).nullable().optional(),
    socialLinks: z.record(z.string(), z.string().max(300)).nullable().optional(),
    gradingSystem: z.enum(["numeric_10","numeric_20","numeric_100","letter"]).optional(),
    showBio: z.boolean().optional(), showHeadline: z.boolean().optional(),
    showFaculty: z.boolean().optional(), showSemester: z.boolean().optional(),
    showClassId: z.boolean().optional(), showRegNumber: z.boolean().optional(),
    showBloodGroup: z.boolean().optional(), showLocation: z.boolean().optional(),
    showEmail: z.boolean().optional(), showSkills: z.boolean().optional(),
    showSocialLinks: z.boolean().optional(), showStats: z.boolean().optional(),
    showAchievements: z.boolean().optional(),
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
  // Repeat rule (daily/weekly/monthly from the forms). Shared by
  // create + patch: create lacked it, so Add Task repeat was dropped.
  recurrenceRule: z.string().trim().max(200).nullable().optional(),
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
    subtasks: z.array(z.object({
      id: z.string().max(80), title: z.string().max(240),
      is_completed: z.boolean().optional(), completed: z.boolean().optional(),
    }).passthrough()).max(100).optional(),
    attachments: z.array(z.unknown()).max(20).optional(),
    recurrenceRule: taskFields.recurrenceRule,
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
