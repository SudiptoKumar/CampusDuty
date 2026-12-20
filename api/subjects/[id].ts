import { and, eq } from "drizzle-orm";
import { requireUser } from "../_lib/auth.js";
import { missingDbEnv, subjects, withUserDb } from "../_lib/db.js";
import { accessDenied, dbFailure, guardRequest } from "../_lib/guard.js";
import { methodNotAllowed, notConfigured, parseBody, send } from "../_lib/http.js";
import type { ApiRequest, ApiResponse } from "../_lib/http.js";
import { subjectPatchSchema, uuidSchema, validationIssueFields } from "../_lib/validate.js";

async function inner(req: ApiRequest, res: ApiResponse): Promise<void> {
  if (req.method !== "PATCH" && req.method !== "DELETE") return methodNotAllowed(res, "PATCH, DELETE");
  if (!guardRequest(req, res)) return;
  const rawId = (req as { query?: Record<string, string | string[]> }).query?.id;
  const id = uuidSchema.safeParse(Array.isArray(rawId) ? rawId[0] : rawId);
  if (!id.success) return send(res, 400, { error: "validation_failed" });
  const auth = await requireUser(req);
  if (auth.ok === false) {
    if (auth.status === 503) return notConfigured(res, auth.missing ?? []);
    return send(res, 401, { error: "unauthorized" });
  }
  const parsed = req.method === "PATCH" ? subjectPatchSchema.safeParse(parseBody(req)) : null;
  if (parsed && !parsed.success) {
    return send(res, 400, { error: "validation_failed", issues: validationIssueFields(parsed.error) });
  }
  const own = and(eq(subjects.id, id.data), eq(subjects.userId, auth.user.id));
  const result = await withUserDb(auth.user, async (tx) => {
    if (req.method === "DELETE") {
      const rows = await tx.delete(subjects).where(own).returning({ id: subjects.id });
      return rows.length ? { kind: "deleted" as const } : { kind: "missing" as const };
    }
    const rows = await tx.update(subjects)
      .set({ ...(parsed?.success ? parsed.data : {}), updatedAt: new Date() })
      .where(own).returning();
    return rows.length ? { kind: "updated" as const, row: rows[0] } : { kind: "missing" as const };
  });
  if (!result) return notConfigured(res, missingDbEnv());
  if (result.ok === false) return accessDenied(res, result.decision);
  if (result.value.kind === "missing") return send(res, 404, { error: "not_found" });
  if (result.value.kind === "deleted") return send(res, 200, { deleted: true });
  send(res, 200, { subject: result.value.row });
}
export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  try { await inner(req, res); } catch { dbFailure(res); }
}
