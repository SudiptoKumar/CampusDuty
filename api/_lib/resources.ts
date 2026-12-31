// Generic Neon resource CRUD (round 1 all-input fix). One catchall
// function serves every table: no new Vercel functions. Table and
// column names come only from this allowlist; values are always
// bound parameters. Owner column is forced from the verified user,
// never trusted from the client. RLS (0002) is the second wall.
import { sql } from "drizzle-orm";
import type { UserTx } from "./db.js";
import { attachmentIssues } from "./validate.js";

type ColType = "s" | "n" | "b" | "j" | "a" | "u";
export interface ResourceConfig {
  owner: string | null;
  publicRead?: boolean;
  readOnly?: boolean;
  cols: Record<string, ColType>;
}
const c = (spec: string): Record<string, ColType> => {
  const out: Record<string, ColType> = {};
  for (const part of spec.split(" ")) {
    const [name, type] = part.split(":");
    out[name] = (type ?? "s") as ColType;
  }
  return out;
};
export const RESOURCES: Record<string, ResourceConfig> = {
  teachers: { owner: "user_id", cols: c("first_name last_name email phone address office_hours website") },
  terms: { owner: "user_id", cols: c("name start_date end_date") },
  holidays: { owner: "user_id", cols: c("name start_date end_date push_schedule:b notes") },
  subjects: { owner: "user_id", cols: c("name color room icon teacher_id:u") },
  classes: { owner: "user_id", cols: c("subject_id:u day:n start_time end_time room type recurrence notes") },
  tasks: { owner: "user_id", cols: c("subject_id:u title due_date due_time type priority is_completed:b notes subtasks:j attachments:j recurrence_rule submission_status category duration_minutes:n color remind_minutes:n") },
  attendance: { owner: "user_id", cols: c("subject_id:u class_id:u date status excused:b notes") },
  grades: { owner: "user_id", cols: c("subject_id:u term_id:u date type value:n max_score:n weight:n notes") },
  class_teachers: { owner: "user_id", cols: c("class_id:u teacher_id:u") },
  subject_teachers: { owner: "user_id", cols: c("subject_id:u teacher_id:u") },
  achievements: { owner: "user_id", cols: c("achievement_key") },
  expenses: { owner: "user_id", cols: c("amount:n category description expense_date") },
  goals: { owner: "user_id", cols: c("title target:n current:n unit color is_completed:b") },
  notes: { owner: "user_id", cols: c("title content category color is_pinned:b") },
  classroom_posts: { owner: "user_id", publicRead: true, cols: c("content faculty semester:n visibility is_pinned:b is_published:b scheduled_at share_slug tags:a attachments:j") },
  post_comments: { owner: "user_id", publicRead: true, cols: c("post_id:u parent_id:u content") },
  post_reactions: { owner: "user_id", publicRead: true, cols: c("post_id:u emoji") },
  post_bookmarks: { owner: "user_id", cols: c("post_id:u") },
  polls: { owner: "user_id", publicRead: true, cols: c("question options:j share_code") },
  poll_votes: { owner: "voter_id", cols: c("poll_id:u option_index:n") },
  direct_messages: { owner: "sender_id", cols: c("receiver_id:u content context_type context_id:u is_read:b") },
  campus_events: { owner: "created_by", publicRead: true, cols: c("title description event_date start_time end_time location event_type faculty is_global:b") },
  app_notifications: { owner: null, publicRead: true, readOnly: true, cols: c("title content type is_active:b") },
  user_notification_reads: { owner: "user_id", cols: c("notification_id:u") },
  user_activity_notifications: { owner: "user_id", cols: c("actor_id:u type reference_id:u content is_read:b") },
  marketplace_listings: { owner: "user_id", publicRead: true, cols: c("title description price:n category condition status image_urls:a seller_name seller_username seller_faculty seller_semester:n") },
  tutor_profiles: { owner: "user_id", publicRead: true, cols: c("tutor_name tutor_username tutor_faculty tutor_semester:n subjects:a rate availability bio is_active:b") },
  study_rooms: { owner: "created_by", publicRead: true, cols: c("name invite_code video_link max_members:n is_active:b") },
  // publicRead only lifts the app-level owner filter so a room's
// member list returns every member; RLS (0012) still scopes rows
// to members of that room / its creator.
  study_room_members: { owner: "user_id", publicRead: true, cols: c("room_id:u") },
  shared_links: { owner: "user_id", cols: c("title data:j include_subjects:b include_teachers:b include_classes:b expires_at") },
  import_history: { owner: "user_id", cols: c("shared_link_id:u") },
  user_roles: { owner: "user_id", readOnly: true, cols: c("role") },
  system_settings: { owner: null, publicRead: true, readOnly: true, cols: c("key value:j") },
  profiles: { owner: "user_id", publicRead: true, readOnly: true,
    cols: c("name username faculty semester:n headline bio avatar_url class_id reg_number blood_group location email") },
};
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export interface Filter { col: string; op: string; val: unknown }
const OPS = new Set(["eq","neq","gt","gte","lt","lte","in","is","ilike","contains"]);

export function cleanRow(table: string, input: unknown, userId: string): Record<string, unknown> | { error: string[] } {
  const cfg = RESOURCES[table];
  if (!cfg || !input || typeof input !== "object" || Array.isArray(input)) return { error: ["body"] };
  const out: Record<string, unknown> = {};
  const bad: string[] = [];
  for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
    if (key === "id" || key === "created_at" || key === "updated_at" || key === cfg.owner) continue;
    const type = cfg.cols[key];
    if (!type) continue; // legacy extra fields are dropped, never stored
    if (value === undefined) continue;
    if (value === null) { out[key] = null; continue; }
    if (type === "u" && (typeof value !== "string" || !UUID_RE.test(value))) { bad.push(key); continue; }
    if (type === "n" && (typeof value !== "number" || !Number.isFinite(value))) {
      const num = Number(value);
      if (!Number.isFinite(num)) { bad.push(key); continue; }
      out[key] = num; continue;
    }
    if (type === "b" && typeof value !== "boolean") { bad.push(key); continue; }
    if (type === "s" && typeof value !== "string") { out[key] = String(value); continue; }
    if (type === "s" && (value as string).length > 20000) { bad.push(key); continue; }
    out[key] = value;
  }
  // Generic route must not be a validation bypass for tasks
  // (audit B1): same category length, color format and attachment
  // rules as the task routes.
  if (table === "tasks") {
    if ("category" in out && out.category !== null) {
      const category = String(out.category).trim();
      if (!category || category.length > 80) bad.push("category");
      else out.category = category;
    }
    if ("color" in out && out.color !== null
      && !/^#[0-9A-Fa-f]{6}$/.test(String(out.color))) bad.push("color");
    if ("attachments" in out
      && (out.attachments === null || attachmentIssues(out.attachments).length)) {
      bad.push("attachments");
    }
  }
  if (bad.length) return { error: bad };
  if (cfg.owner) out[cfg.owner] = userId;
  return out;
}
export function cleanFilters(table: string, input: unknown): Filter[] {
  const cfg = RESOURCES[table];
  if (!cfg || !Array.isArray(input)) return [];
  const out: Filter[] = [];
  for (const f of input.slice(0, 12)) {
    if (!f || typeof f !== "object") continue;
    const { col, op, val } = f as Filter;
    if (typeof col !== "string" || !OPS.has(op)) continue;
    if (col !== "id" && col !== cfg.owner && !cfg.cols[col] &&
        !["created_at","updated_at","receiver_id","sender_id","voter_id","created_by"].includes(col)) continue;
    out.push({ col, op, val });
  }
  return out;
}
function rowsOf(result: unknown): Record<string, unknown>[] {
  const r = result as { rows?: Record<string, unknown>[] };
  return r.rows ?? (result as Record<string, unknown>[]);
}
function whereSql(filters: Filter[]) {
  const parts = filters.map((f) => {
    const col = sql.raw(`"${f.col}"`);
    switch (f.op) {
      case "neq": return sql`${col} <> ${f.val}`;
      case "gt": return sql`${col} > ${f.val}`;
      case "gte": return sql`${col} >= ${f.val}`;
      case "lt": return sql`${col} < ${f.val}`;
      case "lte": return sql`${col} <= ${f.val}`;
      case "in": {
        const vals = Array.isArray(f.val) ? f.val.slice(0, 200) : [f.val];
        return vals.length ? sql`${col} IN (${sql.join(vals.map((v) => sql`${v}`), sql`, `)})` : sql`false`;
      }
      case "is": return f.val === null ? sql`${col} IS NULL` : sql`${col} IS NOT NULL`;
      case "ilike": return sql`${col}::text ILIKE ${"%" + String(f.val).replace(/[%_]/g, "") + "%"}`;
      case "contains": return sql`${col} @> ${JSON.stringify(f.val)}::jsonb`;
      default: return sql`${col} = ${f.val}`;
    }
  });
  return parts.length ? sql` WHERE ${sql.join(parts, sql` AND `)}` : sql``;
}
const ident = (table: string) => sql.raw(`public."${table}"`);

export async function resourceList(tx: UserTx, table: string, userId: string,
  filters: Filter[], order?: { col: string; asc: boolean }, limit = 500) {
  const cfg = RESOURCES[table];
  const all = [...filters];
  if (!cfg.publicRead && cfg.owner) {
    // direct_messages: sender or receiver; handled by RLS + caller filter
    if (table !== "direct_messages") all.push({ col: cfg.owner, op: "eq", val: userId });
  }
  // Tables without created_at: ordering by it errors, and inside a
  // transaction that error aborts the tx so a retry cannot recover
  // (study_room_members has joined_at; its member list always read
  // empty). Order those by a column they actually have.
  const NO_CREATED_AT: Record<string, string> = {
    study_room_members: "joined_at",
    achievements: "id",
    user_notification_reads: "id",
    import_history: "id",
    system_settings: "id",
  };
  const fallbackCol = NO_CREATED_AT[table] ?? "created_at";
  const orderCol = order && (cfg.cols[order.col]
      || ["updated_at","id"].includes(order.col)
      || (order.col === "created_at" && !NO_CREATED_AT[table])
      || order.col === fallbackCol)
    ? order.col : fallbackCol;
  const dir = order?.asc === false ? "DESC" : "ASC";
  const lim = Math.min(Math.max(limit, 1), 1000);
  if (table === "profiles") {
    // Public-safe projection only; RLS own-row policy would hide
    // classmates, so read through the SECURITY DEFINER helper per row
    // is too slow: select safe columns, hide private by show flags.
    return rowsOf(await tx.execute(sql`SELECT user_id, username, name, avatar_url,
      CASE WHEN show_headline THEN headline END AS headline,
      CASE WHEN show_bio THEN bio END AS bio,
      CASE WHEN show_faculty THEN faculty::text END AS faculty,
      CASE WHEN show_semester THEN semester END AS semester,
      CASE WHEN show_class_id THEN class_id END AS class_id,
      CASE WHEN show_reg_number THEN reg_number END AS reg_number,
      CASE WHEN show_blood_group THEN blood_group END AS blood_group,
      CASE WHEN show_location THEN location END AS location,
      CASE WHEN show_email THEN email END AS email,
      skills, social_links, visit_streak, total_visits, created_at
      FROM public.profiles${whereSql(all)} LIMIT ${lim}`));
  }
  try {
    return rowsOf(await tx.execute(sql`SELECT * FROM ${ident(table)}${whereSql(all)} ORDER BY ${sql.raw(`"${orderCol}"`)} ${sql.raw(dir)} NULLS LAST LIMIT ${lim}`));
  } catch {
    return rowsOf(await tx.execute(sql`SELECT * FROM ${ident(table)}${whereSql(all)} LIMIT ${lim}`));
  }
}
async function ensureGradeTerm(tx: UserTx, userId: string, row: Record<string, unknown>) {
  if (row.term_id) return;
  const year = new Date().getFullYear();
  const existing = rowsOf(await tx.execute(sql`SELECT id FROM public.terms WHERE user_id = ${userId}::uuid ORDER BY created_at LIMIT 1`));
  if (existing[0]?.id) { row.term_id = existing[0].id; return; }
  const made = rowsOf(await tx.execute(sql`INSERT INTO public.terms (user_id, name, start_date, end_date)
    VALUES (${userId}::uuid, ${"Term " + year}, ${year + "-01-01"}, ${year + "-12-31"}) RETURNING id`));
  row.term_id = made[0]?.id;
}
export async function resourceInsert(tx: UserTx, table: string, userId: string, rowsIn: Record<string, unknown>[]) {
  const out: Record<string, unknown>[] = [];
  for (const row of rowsIn.slice(0, 100)) {
    if (table === "grades") await ensureGradeTerm(tx, userId, row);
    if (table === "classroom_posts" && !row.share_slug) {
      row.share_slug = crypto.randomUUID().replace(/-/g, "").slice(0, 12);
    }
    if (table === "polls" && !row.share_code) row.share_code = crypto.randomUUID().slice(0, 8).toUpperCase();
    if (table === "study_rooms" && !row.invite_code) row.invite_code = crypto.randomUUID().slice(0, 8).toUpperCase();
    if (table === "shared_links" && !row.share_code) {
      row.share_code = String(Math.floor(100000 + Math.random() * 900000));
    }
    const keys = Object.keys(row);
    const vals = keys.map((k) => {
      const v = row[k];
      const type = RESOURCES[table].cols[k];
      if (type === "j" && v !== null) return sql`${JSON.stringify(v)}::jsonb`;
      if (type === "a" && Array.isArray(v)) {
        return v.length
          ? sql`ARRAY[${sql.join(v.map((x) => sql`${String(x)}`), sql`, `)}]::text[]`
          : sql`ARRAY[]::text[]`;
      }
      return sql`${v}`;
    });
    const cols = sql.join(keys.map((k) => sql.raw(`"${k}"`)), sql`, `);
    // Junction rows are unique per pair (subject/class + teacher):
    // re-linking an already-linked teacher must be a no-op, not a
    // unique-violation 500 that fails the whole subject edit save.
    const conflict = table === "subject_teachers" || table === "class_teachers"
      || table === "study_room_members"
      ? sql` ON CONFLICT DO NOTHING`
      : sql``;
    const inserted = rowsOf(await tx.execute(sql`INSERT INTO ${ident(table)} (${cols}) VALUES (${sql.join(vals, sql`, `)})${conflict} RETURNING *`));
    out.push(...inserted);
    // Creator auto-joins their study room in the same transaction:
    // a separate client insert left rooms with 0 members when it
    // failed or timed out after the room row was already created.
    if (table === "study_rooms" && inserted[0]?.id) {
      await tx.execute(sql`INSERT INTO public.study_room_members (room_id, user_id)
        VALUES (${inserted[0].id}::uuid, ${userId}::uuid) ON CONFLICT DO NOTHING`);
    }
  }
  return out;
}
export async function resourceUpdate(tx: UserTx, table: string, userId: string,
  patch: Record<string, unknown>, filters: Filter[]) {
  const cfg = RESOURCES[table];
  const entries = Object.entries(patch).filter(([k]) => k !== cfg.owner);
  if (!entries.length) return [];
  const sets = entries.map(([k, v]) => {
    const type = cfg.cols[k];
    if (type === "j" && v !== null) return sql`${sql.raw(`"${k}"`)} = ${JSON.stringify(v)}::jsonb`;
    if (type === "a" && Array.isArray(v)) {
      return v.length
        ? sql`${sql.raw(`"${k}"`)} = ARRAY[${sql.join(v.map((x) => sql`${String(x)}`), sql`, `)}]::text[]`
        : sql`${sql.raw(`"${k}"`)} = ARRAY[]::text[]`;
    }
    return sql`${sql.raw(`"${k}"`)} = ${v}`;
  });
  const all = [...filters];
  if (cfg.owner && table !== "direct_messages") all.push({ col: cfg.owner, op: "eq", val: userId });
  return rowsOf(await tx.execute(sql`UPDATE ${ident(table)} SET ${sql.join(sets, sql`, `)}${whereSql(all)} RETURNING *`));
}
export async function resourceDelete(tx: UserTx, table: string, userId: string, filters: Filter[]) {
  const cfg = RESOURCES[table];
  if (table === "polls") {
    // Transactional owner-checked delete: votes have no client
    // delete policy, so the old two-step client delete orphaned
    // every vote. Verify ownership first, then votes, then poll.
    const idFilter = filters.find((f) => f.col === "id" && f.op === "eq");
    if (!idFilter) return [];
    const owned = rowsOf(await tx.execute(sql`SELECT id FROM public.polls WHERE id = ${String(idFilter.val)}::uuid AND user_id = ${userId}::uuid`));
    if (!owned.length) return [];
    // poll_votes has no DELETE grant/policy for cd_app; FK
    // fk_poll_votes_poll_id ON DELETE CASCADE removes votes.
    return rowsOf(await tx.execute(sql`DELETE FROM public.polls WHERE id = ${String(idFilter.val)}::uuid AND user_id = ${userId}::uuid RETURNING id`));
  }
  const all = [...filters];
  if (cfg.owner && table !== "direct_messages") all.push({ col: cfg.owner, op: "eq", val: userId });
  if (!all.length) return [];
  return rowsOf(await tx.execute(sql`DELETE FROM ${ident(table)}${whereSql(all)} RETURNING id`));
}
