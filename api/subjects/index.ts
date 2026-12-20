import { asc, eq } from "drizzle-orm";
import { requireUser } from "../_lib/auth.js";
import { missingDbEnv, subjects, withUserDb } from "../_lib/db.js";
import { accessDenied, dbFailure, guardRequest } from "../_lib/guard.js";
import { methodNotAllowed, notConfigured, parseBody, send } from "../_lib/http.js";
import { subjectCreateSchema, validationIssueFields } from "../_lib/validate.js";
import type { ApiRequest, ApiResponse } from "../_lib/http.js";

async function inner(req: ApiRequest, res: ApiResponse): Promise<void> {
  if (req.method !== "GET" && req.method !== "POST") return methodNotAllowed(res, "GET, POST");
  if (!guardRequest(req, res)) return;
  const auth = await requireUser(req);
  if (auth.ok === false) {
    if (auth.status === 503) return notConfigured(res, auth.missing ?? []);
    return send(res, 401, { error: "unauthorized" });
  }
  const parsed = req.method === "POST" ? subjectCreateSchema.safeParse(parseBody(req)) : null;
  if (parsed && !parsed.success) {
    return send(res, 400, { error: "validation_failed", issues: validationIssueFields(parsed.error) });
  }
  const result = await withUserDb(auth.user, async (tx) => {
    if (req.method === "GET" || !parsed?.success) {
      return { kind: "list" as const, rows: await tx.select().from(subjects)
        .where(eq(subjects.userId, auth.user.id)).orderBy(asc(subjects.name)) };
    }
    const now = new Date();
    const rows = await tx.insert(subjects).values({
      id: crypto.randomUUID(), userId: auth.user.id, name: parsed.data.name,
      color: parsed.data.color ?? "#15803d", room: parsed.data.room ?? null,
      icon: parsed.data.icon ?? null, teacherId: parsed.data.teacherId ?? null,
      createdAt: now, updatedAt: now,
    }).returning();
    return { kind: "created" as const, rows };
  });
  if (!result) return notConfigured(res, missingDbEnv());
  if (result.ok === false) return accessDenied(res, result.decision);
  if (result.value.kind === "list") return send(res, 200, { subjects: result.value.rows });
  send(res, 201, { subject: result.value.rows[0] });
}
export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  try { await inner(req, res); } catch { dbFailure(res); }
}
