import { sql } from "drizzle-orm";
import { requireUser } from "./_lib/auth.js";
import { missingDbEnv, withUserDb } from "./_lib/db.js";
import { accessDenied, dbFailure, guardRequest } from "./_lib/guard.js";
import { methodNotAllowed, notConfigured, parseBody, send } from "./_lib/http.js";
import type { ApiRequest, ApiResponse } from "./_lib/http.js";
import {
  RESOURCES, cleanFilters, cleanRow, resourceDelete, resourceInsert,
  resourceList, resourceUpdate,
} from "./_lib/resources.js";
import { resolveCatchallRoute } from "./_lib/route.js";

// Catchall: generic Neon resources + rpc compat. No new Vercel
// function files (Hobby 12 limit). Unknown paths stay JSON 404.
function pathOf(req: ApiRequest): string[] {
  const raw = (req.url ?? "").split("?")[0];
  return raw.split("/").filter(Boolean).map(decodeURIComponent);
}
function queryOf(req: ApiRequest): URLSearchParams {
  return new URLSearchParams((req.url ?? "").split("?")[1] ?? "");
}
const rowsOf = (r: unknown) =>
  (r as { rows?: Record<string, unknown>[] }).rows ?? (r as Record<string, unknown>[]);

async function rpc(tx: Parameters<Parameters<typeof withUserDb>[1]>[0],
  userId: string, name: string, args: Record<string, unknown>) {
  const roles = rowsOf(await tx.execute(sql`SELECT role::text AS role FROM public.user_roles WHERE user_id = ${userId}::uuid`)).map((r) => r.role);
  const isAdmin = roles.includes("admin") || roles.includes("super_admin");
  const needAdmin = () => { if (!isAdmin) throw Object.assign(new Error("forbidden"), { status: 403 }); };
  switch (name) {
    case "get_public_profiles": {
      const ids = Array.isArray(args._user_ids) ? args._user_ids.slice(0, 100) : [];
      const out = [];
      for (const id of ids) {
        const r = rowsOf(await tx.execute(sql`SELECT cd_private.public_profile(${String(id)}::uuid) AS p`));
        if (r[0]?.p) out.push(r[0].p);
      }
      return out;
    }
    case "get_public_profile_by_username": {
      const r = rowsOf(await tx.execute(sql`SELECT user_id FROM public.profiles WHERE lower(username) = lower(${String(args._username ?? "")}) LIMIT 1`));
      if (!r[0]) return null;
      const p = rowsOf(await tx.execute(sql`SELECT cd_private.public_profile(${String(r[0].user_id)}::uuid) AS p`));
      return p[0]?.p ?? null;
    }
    case "get_public_profile_achievements": {
      return rowsOf(await tx.execute(sql`SELECT * FROM public.achievements WHERE user_id = ${String(args._user_id ?? "")}::uuid`));
    }
    case "get_public_post_by_slug": {
      const r = rowsOf(await tx.execute(sql`SELECT * FROM public.classroom_posts WHERE share_slug = ${String(args._slug ?? "")} AND is_published AND visibility = 'everyone' LIMIT 1`));
      return r[0] ?? null;
    }
    case "get_shared_link_by_code": {
      const r = rowsOf(await tx.execute(sql`SELECT cd_private.shared_link_by_code(${String(args._code ?? "")}) AS v`));
      return r[0]?.v ?? null;
    }
    case "get_shared_link_by_token": {
      const r = rowsOf(await tx.execute(sql`SELECT cd_private.shared_link_by_token(${String(args._token ?? "")}) AS v`));
      return r[0]?.v ?? null;
    }
    case "poll_vote_counts": {
      return rowsOf(await tx.execute(sql`SELECT option_index, votes::int AS votes FROM cd_private.poll_vote_counts(${String(args._poll_id ?? "")}::uuid)`));
    }
    case "increment_shared_link_view_count": {
      await tx.execute(sql`SELECT cd_private.increment_shared_link_import(${String(args._token ?? "")})`);
      return null;
    }
    case "is_user_blocked": {
      const r = rowsOf(await tx.execute(sql`SELECT cd_is_blocked(${String(args._target_user_id ?? userId)}::uuid) AS v`));
      return Boolean(r[0]?.v);
    }
    case "get_all_users_for_admin": needAdmin();
      return rowsOf(await tx.execute(sql`SELECT p.*, COALESCE((SELECT array_agg(role::text) FROM public.user_roles r WHERE r.user_id = p.user_id), '{}') AS roles FROM public.profiles p ORDER BY p.created_at DESC LIMIT 500`));
    case "get_admin_user_stats": needAdmin(); {
      const r = rowsOf(await tx.execute(sql`SELECT (SELECT count(*)::int FROM public.profiles) AS total_users,
        (SELECT count(*)::int FROM public.classroom_posts) AS total_posts,
        (SELECT count(*)::int FROM public.tasks) AS total_tasks,
        (SELECT count(*)::int FROM public.subjects) AS total_subjects`));
      return r[0] ?? {};
    }
    case "get_admin_audit_logs": needAdmin();
      return rowsOf(await tx.execute(sql`SELECT * FROM public.admin_audit_logs ORDER BY created_at DESC LIMIT 200`));
    case "admin_search_posts": needAdmin();
      return rowsOf(await tx.execute(sql`SELECT * FROM public.classroom_posts WHERE content ILIKE ${"%" + String(args._query ?? "").replace(/[%_]/g, "") + "%"} ORDER BY created_at DESC LIMIT 100`));
    case "get_user_insight": needAdmin(); {
      const id = String(args._target_user_id ?? "");
      const r = rowsOf(await tx.execute(sql`SELECT * FROM public.profiles WHERE user_id = ${id}::uuid LIMIT 1`));
      return r[0] ?? null;
    }
    case "promote_to_cr": case "demote_from_cr":
    case "promote_to_admin": case "demote_from_admin": {
      needAdmin();
      const role = name.includes("_cr") ? "cr" : "admin";
      const target = String(args._target_user_id ?? "");
      if (name.startsWith("promote")) {
        await tx.execute(sql`INSERT INTO public.user_roles (user_id, role) VALUES (${target}::uuid, ${role}::public.app_role) ON CONFLICT DO NOTHING`);
      } else {
        await tx.execute(sql`DELETE FROM public.user_roles WHERE user_id = ${target}::uuid AND role = ${role}::public.app_role`);
      }
      return null;
    }
    case "block_user": needAdmin();
      await tx.execute(sql`INSERT INTO public.user_blocks (user_id, blocked_by, reason, expires_at) VALUES (${String(args._target_user_id)}::uuid, ${userId}::uuid, ${args._reason ?? null}, ${args._expires_at ?? null})`);
      return null;
    case "unblock_user": needAdmin();
      await tx.execute(sql`UPDATE public.user_blocks SET is_active = false WHERE user_id = ${String(args._target_user_id)}::uuid AND is_active`);
      return null;
    case "shadow_ban_user": needAdmin();
      await tx.execute(sql`UPDATE public.profiles SET is_shadow_banned = ${Boolean(args._banned ?? true)} WHERE user_id = ${String(args._target_user_id)}::uuid`);
      return null;
    case "soft_delete_user": needAdmin();
      await tx.execute(sql`UPDATE public.profiles SET is_soft_deleted = true WHERE user_id = ${String(args._target_user_id)}::uuid`);
      return null;
    case "hard_delete_user": needAdmin();
      await tx.execute(sql`DELETE FROM public.profiles WHERE user_id = ${String(args._target_user_id)}::uuid`);
      return null;
    case "admin_update_user_profile": needAdmin(); {
      const patch = (args._updates ?? {}) as Record<string, unknown>;
      const allowed = ["name","username","faculty","semester","bio","headline"];
      const sets = Object.entries(patch).filter(([k]) => allowed.includes(k));
      for (const [k, v] of sets) {
        await tx.execute(sql`UPDATE public.profiles SET ${sql.raw(`"${k}"`)} = ${v} WHERE user_id = ${String(args._target_user_id)}::uuid`);
      }
      return null;
    }
    case "toggle_maintenance_mode": needAdmin();
      await tx.execute(sql`INSERT INTO public.system_settings (key, value, updated_by) VALUES ('maintenance_mode', ${JSON.stringify({ enabled: Boolean(args._enabled) })}::jsonb, ${userId}::uuid)
        ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()`);
      return null;
    default:
      throw Object.assign(new Error("unknown_rpc"), { status: 404 });
  }
}

async function inner(req: ApiRequest, res: ApiResponse): Promise<void> {
  const parts = pathOf(req);
  const route = resolveCatchallRoute(parts, queryOf(req));
  if (!route) return send(res, 404, { error: "not_found" });
  const isRpc = route.kind === "rpc";
  if (!guardRequest(req, res)) return;
  const auth = await requireUser(req);
  if (auth.ok === false) {
    if (auth.status === 503) return notConfigured(res, auth.missing ?? []);
    return send(res, 401, { error: "unauthorized" });
  }
  const body = (parseBody(req) ?? {}) as Record<string, unknown>;
  const result = await withUserDb(auth.user, async (tx) => {
    if (isRpc) {
      return { status: 200, data: await rpc(tx, auth.user.id, route.kind === "rpc" ? route.name : "", body) };
    }
    const table = route.kind === "resource" ? route.table : "";
    const cfg = RESOURCES[table];
    if (!cfg) return { status: 404, data: { error: "unknown_resource" } };
    const id = route.kind === "resource" ? route.id : undefined;
    const q = queryOf(req);
    let filters = cleanFilters(table, body.filters);
    try {
      const raw = q.get("filters");
      if (raw) filters = cleanFilters(table, JSON.parse(raw));
    } catch { /* ignore malformed */ }
    if (id) filters = [...filters, { col: "id", op: "eq", val: id }];
    if (req.method === "GET") {
      const orderRaw = q.get("order") ?? "";
      const [col, dir] = orderRaw.split(".");
      const rows = await resourceList(tx, table, auth.user.id, filters,
        col ? { col, asc: dir !== "desc" } : undefined,
        Number(q.get("limit") ?? 500));
      return { status: 200, data: { rows } };
    }
    if (cfg.readOnly) return { status: 403, data: { error: "read_only" } };
    if (req.method === "POST") {
      const input = Array.isArray(body.rows) ? body.rows : [body.row ?? body];
      const cleaned: Record<string, unknown>[] = [];
      for (const row of input) {
        const c = cleanRow(table, row, auth.user.id);
        if ("error" in c) return { status: 400, data: { error: "validation_failed", issues: c.error } };
        cleaned.push(c);
      }
      return { status: 201, data: { rows: await resourceInsert(tx, table, auth.user.id, cleaned) } };
    }
    if (req.method === "PATCH") {
      const c = cleanRow(table, body.patch ?? {}, auth.user.id);
      if ("error" in c) return { status: 400, data: { error: "validation_failed", issues: c.error } };
      const rows = await resourceUpdate(tx, table, auth.user.id, c, filters);
      return { status: rows.length ? 200 : 404, data: { rows } };
    }
    if (req.method === "DELETE") {
      const rows = await resourceDelete(tx, table, auth.user.id, filters);
      return { status: 200, data: { rows, deleted: rows.length } };
    }
    return { status: 405, data: { error: "method_not_allowed" } };
  });
  if (!result) return notConfigured(res, missingDbEnv());
  if (result.ok === false) return accessDenied(res, result.decision);
  const data = result.value.data;
  // RPC results always wrapped {data: result}: a shared-link object
  // has its own `data` payload field, and sending it bare made the
  // client shim unwrap the payload and lose id/title (Link Not Found).
  send(res, result.value.status,
    (isRpc ? { data } : data && typeof data === "object" && !Array.isArray(data) ? data : { data }) as Record<string, unknown>);
}
export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  try { await inner(req, res); } catch (e) {
    const status = (e as { status?: number }).status;
    if (status === 403) return send(res, 403, { error: "forbidden" });
    if (status === 404) return send(res, 404, { error: "not_found" });
    dbFailure(res);
  }
}
