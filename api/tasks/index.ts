import { and, asc, eq, sql } from "drizzle-orm";
import { requireUser } from "../_lib/auth.js";
import { missingDbEnv, subjects, tasks, withUserDb } from "../_lib/db.js";
import { accessDenied, dbFailure, guardRequest } from "../_lib/guard.js";
import { methodNotAllowed, notConfigured, parseBody, send } from "../_lib/http.js";
import type { ApiRequest, ApiResponse } from "../_lib/http.js";
import { taskCreateSchema, validationIssueFields } from "../_lib/validate.js";
import { createHash } from "node:crypto";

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
  const rawKey = req.headers["idempotency-key"] ?? req.headers["Idempotency-Key"];
  const rawKeyValue = Array.isArray(rawKey) ? rawKey[0] : rawKey;
  // Never silently truncate: two different long keys sharing a
  // 128-char prefix would collide into one claim. Reject instead.
  if (rawKeyValue && rawKeyValue.length > 128) {
    return send(res, 400, { error: "validation_failed", issues: ["idempotencyKey"] });
  }
  const idempotencyKey = rawKeyValue || null;
  const payloadHash = parsed?.success
    ? createHash("sha256").update(JSON.stringify(parsed.data)).digest("hex") : null;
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
    if (idempotencyKey && payloadHash) {
      await tx.execute(sql`
        DELETE FROM public.idempotency_keys
        WHERE user_id = ${auth.user.id} AND created_at < now() - interval '30 days'`);
      const claim = await tx.execute(sql`
        INSERT INTO public.idempotency_keys (user_id, idempotency_key, payload_hash)
        VALUES (${auth.user.id}, ${idempotencyKey}, ${payloadHash})
        ON CONFLICT (user_id, idempotency_key) DO NOTHING
        RETURNING idempotency_key`);
      const claimed = ((claim as unknown as { rows?: unknown[] }).rows ?? []).length > 0;
      if (!claimed) {
        const existing = await tx.execute(sql`
          SELECT payload_hash, response FROM public.idempotency_keys
          WHERE user_id = ${auth.user.id} AND idempotency_key = ${idempotencyKey} LIMIT 1`);
        const rows = (existing as unknown as { rows?: { payload_hash: string; response: unknown }[] }).rows ?? [];
        if (rows[0] && rows[0].payload_hash !== payloadHash) {
          return { kind: "idempotency_conflict" as const, rows: [] };
        }
        if (rows[0]?.response) return { kind: "created" as const, rows: [rows[0].response] as never[] };
        return { kind: "idempotency_conflict" as const, rows: [] };
      }
    }
    const now = new Date();
    const rows = await tx.insert(tasks).values({
      id: crypto.randomUUID(), userId: auth.user.id,
      subjectId: parsed.data.subjectId ?? null, title: parsed.data.title,
      dueDate: parsed.data.dueDate, dueTime: parsed.data.dueTime ?? null,
      type: parsed.data.type, priority: parsed.data.priority, isCompleted: false,
      notes: parsed.data.notes ?? null,
      recurrenceRule: parsed.data.recurrenceRule ?? null,
      category: parsed.data.category ?? null,
      durationMinutes: parsed.data.durationMinutes ?? null,
      color: parsed.data.color ?? null,
      remindMinutes: parsed.data.remindMinutes ?? null,
      subtasks: parsed.data.subtasks ?? [], attachments: parsed.data.attachments ?? [],
      createdAt: now, updatedAt: now,
    }).returning();
    if (idempotencyKey && rows[0]) {
      await tx.execute(sql`
        UPDATE public.idempotency_keys SET response = ${JSON.stringify(rows[0])}::jsonb
        WHERE user_id = ${auth.user.id} AND idempotency_key = ${idempotencyKey}`);
    }
    return { kind: "created" as const, rows };
  });
  if (!result) return notConfigured(res, missingDbEnv());
  if (result.ok === false) return accessDenied(res, result.decision);
  if (result.value.kind === "idempotency_conflict") {
    return send(res, 409, { error: "idempotency_conflict" });
  }
  if (result.value.kind === "bad_subject") {
    return send(res, 400, { error: "validation_failed", issues: ["subjectId"] });
  }
  if (result.value.kind === "list") return send(res, 200, { tasks: result.value.rows });
  send(res, 201, { task: result.value.rows[0] });
}
export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  try { await inner(req, res); } catch { dbFailure(res); }
}
