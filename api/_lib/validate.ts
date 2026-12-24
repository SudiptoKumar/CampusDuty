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


/**
 * Attachment budget (audit B1). The request body cap is 524288
 * bytes and attachments travel inline as base64 data URLs, which
 * inflate raw bytes by about 4/3. A 512 KB file therefore never
 * fit the body it was supposedly capped for. Honest caps: at most
 * 350 KB of raw attachment bytes in total, and at most 450000
 * encoded data-URL characters, leaving room for the rest of the
 * task JSON inside the body cap.
 */
export const MAX_ATTACHMENT_TOTAL_BYTES = 350 * 1024;
export const MAX_ATTACHMENT_ENCODED_CHARS = 450_000;
export const ATTACHMENT_MIME_TYPES = [
  "application/pdf", "image/jpeg", "image/png", "image/webp", "image/gif",
] as const;

/** Decoded byte length of a strict base64 string, or null. */
export function decodedBase64Bytes(value: string): number | null {
  if (!value || value.length % 4 !== 0) return null;
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(value)) return null;
  const padding = value.endsWith("==") ? 2 : value.endsWith("=") ? 1 : 0;
  if (padding && value.slice(0, -padding).includes("=")) return null;
  return (value.length / 4) * 3 - padding;
}

/**
 * Full attachment validation shared by the task routes and the
 * generic resource route. For data URLs the declared size must
 * equal the decoded base64 size and the declared type must equal
 * the data URL mime; a lying size/type is rejected, not stored.
 * Returns field names only, never values.
 */
export function attachmentIssues(attachments: unknown): string[] {
  if (!Array.isArray(attachments) || attachments.length > 20) return ["attachments"];
  let totalBytes = 0;
  let encodedChars = 0;
  for (const item of attachments) {
    if (!item || typeof item !== "object" || Array.isArray(item)) return ["attachments"];
    const keys = Object.keys(item as Record<string, unknown>);
    if (keys.some((k) => !["name", "url", "type", "size"].includes(k))) return ["attachments"];
    const { name, url, type, size } = item as Record<string, unknown>;
    if (typeof name !== "string" || !name.trim() || name.trim().length > 240) return ["attachments"];
    if (typeof type !== "string"
      || !(ATTACHMENT_MIME_TYPES as readonly string[]).includes(type)) return ["attachments"];
    if (typeof size !== "number" || !Number.isInteger(size)
      || size < 0 || size > MAX_ATTACHMENT_TOTAL_BYTES) return ["attachments"];
    if (typeof url !== "string" || !url || /\s/.test(url)) return ["attachments"];
    totalBytes += size;
    if (url.startsWith("data:")) {
      const match = /^data:([^;,]+);base64,([A-Za-z0-9+/=]+)$/.exec(url);
      if (!match) return ["attachments"];
      if (match[1] !== type) return ["attachments"];
      const decoded = decodedBase64Bytes(match[2]);
      if (decoded === null || decoded !== size) return ["attachments"];
      encodedChars += url.length;
    } else if (url.startsWith("https://")) {
      if (url.length > 2048) return ["attachments"];
    } else {
      return ["attachments"];
    }
  }
  if (totalBytes > MAX_ATTACHMENT_TOTAL_BYTES) return ["attachments"];
  if (encodedChars > MAX_ATTACHMENT_ENCODED_CHARS) return ["attachments"];
  return [];
}

const attachmentsSchema = z.array(z.object({
  name: z.string().trim().min(1).max(240),
  url: z.string().max(MAX_ATTACHMENT_ENCODED_CHARS + 64)
    .refine((v) => v.startsWith("https://")
      || /^data:(application\/pdf|image\/(jpeg|png|webp|gif));base64,/.test(v)),
  type: z.enum(ATTACHMENT_MIME_TYPES),
  size: z.number().int().min(0).max(MAX_ATTACHMENT_TOTAL_BYTES),
}).strict()).max(20).superRefine((attachments, ctx) => {
  if (attachmentIssues(attachments).length) {
    ctx.addIssue({ code: "custom", message: "attachments" });
  }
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
  category: z.string().trim().min(1).max(80).nullable().optional(),
  durationMinutes: z.number().int().min(1).max(10080).nullable().optional(),
  color: z.string().regex(/^#[0-9A-Fa-f]{6}$/).nullable().optional(),
  remindMinutes: z.number().int().min(0).max(43200).nullable().optional(),
  subtasks: z.array(z.object({
    id: z.string().max(80), title: z.string().trim().min(1).max(240),
    is_completed: z.boolean().optional(), completed: z.boolean().optional(),
  }).strict()).max(100).optional(),
  attachments: attachmentsSchema.optional(),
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
    category: taskFields.category,
    durationMinutes: taskFields.durationMinutes,
    color: taskFields.color,
    remindMinutes: taskFields.remindMinutes,
    subtasks: taskFields.subtasks,
    attachments: taskFields.attachments,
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
