import { and, asc, eq } from "drizzle-orm";
import { requireUser } from "../_lib/auth.js";
import { missingDbEnv, subjects, tasks, withUserDb } from "../_lib/db.js";
import { accessDenied, dbFailure, guardRequest } from "../_lib/guard.js";
import { methodNotAllowed, notConfigured, parseBody, send } from "../_lib/http.js";
import type { ApiRequest, ApiResponse } from "../_lib/http.js";
import { taskCreateSchema, validationIssueFields } from "../_lib/validate.js";

async function inner(req: ApiRequest, res: ApiResponse): Promise<void> {
  if (req.method !== "GET" && req.method !== "POST") return methodNotAllowed(res, "GET, POST");
  if (!guardRequest(req, res)) return;
  const auth = await requireUser(req);
  if (auth.ok === false) {
    if (auth.status === 503) return notConfigured(res, auth.missing ?? []);
    return send(res, 401, { error: "unauthorized" });
  }
  const parsed = req.method === "POST" ? taskCreateSchema.safeParse(parseBody(req)) : null;
  if (parsed && !parsed.success) {
    return send(res, 400, { error: "validation_failed", issues: validationIssueFields(parsed.error) });
  }
  const result = await withUserDb(auth.user, async (tx) => {
    if (req.method === "GET" || !parsed?.success) {
      return { kind: "list" as const, rows: await tx.select().from(tasks)
        .where(eq(tasks.userId, auth.user.id)).orderBy(asc(tasks.dueDate)) };
    }
    if (parsed.data.subjectId) {
      const owned = await tx.select({ id: subjects.id }).from(subjects)
        .where(and(eq(subjects.id, parsed.data.subjectId), eq(subjects.userId, auth.user.id))).limit(1);
      if (owned.length === 0) return { kind: "bad_subject" as const, rows: [] };
    }
    const now = new Date();
    const rows = await tx.insert(tasks).values({
      id: crypto.randomUUID(), userId: auth.user.id,
      subjectId: parsed.data.subjectId ?? null, title: parsed.data.title,
      dueDate: parsed.data.dueDate, dueTime: parsed.data.dueTime ?? null,
      type: parsed.data.type, priority: parsed.data.priority, isCompleted: false,
      notes: parsed.data.notes ?? null,
      recurrenceRule: parsed.data.recurrenceRule ?? null,
      subtasks: [], attachments: [],
      createdAt: now, updatedAt: now,
    }).returning();
    return { kind: "created" as const, rows };
  });
  if (!result) return notConfigured(res, missingDbEnv());
  if (result.ok === false) return accessDenied(res, result.decision);
  if (result.value.kind === "bad_subject") {
    return send(res, 400, { error: "validation_failed", issues: ["subjectId"] });
  }
  if (result.value.kind === "list") return send(res, 200, { tasks: result.value.rows });
  send(res, 201, { task: result.value.rows[0] });
}
export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  try { await inner(req, res); } catch { dbFailure(res); }
}
