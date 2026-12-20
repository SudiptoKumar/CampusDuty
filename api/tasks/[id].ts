import { and, eq } from "drizzle-orm";
import { requireUser } from "../_lib/auth.js";
import { missingDbEnv, subjects, tasks, withUserDb } from "../_lib/db.js";
import { accessDenied, dbFailure, guardRequest } from "../_lib/guard.js";
import { methodNotAllowed, notConfigured, parseBody, send } from "../_lib/http.js";
import type { ApiRequest, ApiResponse } from "../_lib/http.js";
import { taskPatchSchema, uuidSchema, validationIssueFields } from "../_lib/validate.js";

// Ownership in every query + RLS identity: another user's task is 404.
async function inner(req: ApiRequest, res: ApiResponse): Promise<void> {
  if (req.method !== "PATCH" && req.method !== "DELETE") return methodNotAllowed(res, "PATCH, DELETE");
  if (!guardRequest(req, res)) return;
  const rawId = req.query?.id;
  const id = uuidSchema.safeParse(Array.isArray(rawId) ? rawId[0] : rawId);
  if (!id.success) return send(res, 400, { error: "validation_failed" });
  const auth = await requireUser(req);
  if (auth.ok === false) {
    if (auth.status === 503) return notConfigured(res, auth.missing ?? []);
    return send(res, 401, { error: "unauthorized" });
  }
  const parsed = req.method === "PATCH" ? taskPatchSchema.safeParse(parseBody(req)) : null;
  if (parsed && !parsed.success) {
    return send(res, 400, { error: "validation_failed", issues: validationIssueFields(parsed.error) });
  }
  const owned = and(eq(tasks.id, id.data), eq(tasks.userId, auth.user.id));
  const result = await withUserDb(auth.user, async (tx) => {
    if (req.method === "DELETE") {
      const rows = await tx.delete(tasks).where(owned).returning();
      return { kind: rows.length ? "deleted" as const : "missing" as const, row: null };
    }
    if (!parsed?.success) return { kind: "missing" as const, row: null };
    if (parsed.data.subjectId) {
      const ownedSubject = await tx.select({ id: subjects.id }).from(subjects)
        .where(and(eq(subjects.id, parsed.data.subjectId), eq(subjects.userId, auth.user.id))).limit(1);
      if (ownedSubject.length === 0) return { kind: "bad_subject" as const, row: null };
    }
    const rows = await tx.update(tasks).set({ ...parsed.data, updatedAt: new Date() })
      .where(owned).returning();
    return { kind: rows.length ? "updated" as const : "missing" as const, row: rows[0] ?? null };
  });
  if (!result) return notConfigured(res, missingDbEnv());
  if (result.ok === false) return accessDenied(res, result.decision);
  if (result.value.kind === "bad_subject") return send(res, 400, { error: "validation_failed", issues: ["subjectId"] });
  if (result.value.kind === "missing") return send(res, 404, { error: "not_found" });
  if (result.value.kind === "deleted") return send(res, 200, { deleted: true });
  send(res, 200, { task: result.value.row });
}
export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  try { await inner(req, res); } catch { dbFailure(res); }
}
