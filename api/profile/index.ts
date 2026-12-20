import { eq, sql } from "drizzle-orm";
import { requireUser } from "../_lib/auth.js";
import { missingDbEnv, profiles, withUserDb } from "../_lib/db.js";
import { accessDenied, dbFailure, guardRequest } from "../_lib/guard.js";
import { methodNotAllowed, notConfigured, parseBody, send } from "../_lib/http.js";
import type { ApiRequest, ApiResponse } from "../_lib/http.js";
import { profilePatchSchema, validationIssueFields } from "../_lib/validate.js";

// GET provisions the profile idempotently (same UUID every call, G06)
// inside the identity transaction; PATCH updates own row only.
async function inner(req: ApiRequest, res: ApiResponse): Promise<void> {
  if (req.method !== "GET" && req.method !== "PATCH") return methodNotAllowed(res, "GET, PATCH");
  if (!guardRequest(req, res)) return;
  const auth = await requireUser(req);
  if (auth.ok === false) {
    if (auth.status === 503) return notConfigured(res, auth.missing ?? []);
    return send(res, 401, { error: "unauthorized" });
  }
  const patch = req.method === "PATCH" ? profilePatchSchema.safeParse(parseBody(req)) : null;
  if (patch && !patch.success) {
    return send(res, 400, { error: "validation_failed", issues: validationIssueFields(patch.error) });
  }
  const result = await withUserDb(auth.user, async (tx) => {
    let profile;
    if (req.method === "GET" || !patch?.success) {
      const rows = await tx.select().from(profiles).where(eq(profiles.userId, auth.user.id)).limit(1);
      profile = rows[0] ?? null;
    } else {
      const rows = await tx.update(profiles).set({ ...patch.data, updatedAt: new Date() })
        .where(eq(profiles.userId, auth.user.id)).returning();
      profile = rows[0] ?? null;
    }
    if (!profile) return null;
    const roleRows = await tx.execute(sql`
      SELECT role::text AS role FROM public.user_roles WHERE user_id = ${auth.user.id}::uuid`);
    const list = (roleRows as unknown as { rows?: { role: string }[] }).rows
      ?? (roleRows as unknown as { role: string }[]);
    return { profile, roles: list.map((r) => r.role) };
  });
  if (!result) return notConfigured(res, missingDbEnv());
  if (result.ok === false) return accessDenied(res, result.decision);
  if (!result.value) return send(res, 404, { error: "not_found" });
  send(res, 200, { profile: result.value.profile, roles: result.value.roles });
}
export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  try { await inner(req, res); } catch { dbFailure(res); }
}
