// Stage 1.9 G15 machine authz coverage harness.
//
// Executes EVERY authz-matrix decision (8 actors x 4 ops x 35 tables
// = 1,120) against a local scratch PostgreSQL, as restricted
// cd_runtime (SET ROLE + transaction-local app.user_id; anonymous =
// no identity). Conditional decisions run two scenarios: qualifying
// (expected allow) and non-qualifying row/context (expected deny).
// 15 cells reclassified conditional -> allow in Stage 1.9 (moderator
// select on app_notifications/campus_events/post_comments/
// post_reactions, super_admin user_roles insert/update/delete: the
// policy condition cannot fail for those actors) also run both
// scenarios, both expected allow, proving the reclassification.
// Total outcomes: 1,120 + 106 conditional seconds + 15 reclassified
// seconds = 1,241.
//
// Attempt design per decision (state preserved: every outcome is its
// own transaction, rolled back; setup rows are inserted by the
// migration owner before SET ROLE, inside the same transaction):
//   SELECT  target fixture-row visibility (count = 1), or the
//           cd_private function route where the matrix scope is
//           function-only (profiles/shared_links/system_settings/
//           poll_votes aggregates).
//   INSERT  new row owned/shaped by the actor (exceptions mirror the
//           matrix header: study_room_members adds CR to A's room,
//           user_roles grants a role to B, user_blocks blocks B,
//           system_settings creates a key, user_activity_notifications
//           via create_activity_notification()).
//   UPDATE  target fixture row, one granted column (no-grant tables
//           attempt a column anyway: permission denied = deny).
//   DELETE  target fixture row.
// Actual allow = statement succeeds and returns/affects the row (or
// function returns non-null/true). Actual deny = 0 rows / count 0 /
// function null/false / SQLSTATE 42501 (RLS or permission). Any
// other SQLSTATE (unique/FK/not-null/...) is a harness defect and
// counts as FAIL, never as deny.
//
// Bootstrap: own /tmp socket-only cluster from
// /usr/lib/postgresql/16/bin (CD_PG_BIN overrides), applies
// 0002_canonical.sql + fixtures-synthetic.sql, stops and removes
// the cluster after. When run as root, initdb/pg_ctl run as the
// postgres user via su. Set CD_COVERAGE_PGHOST (+PGPORT/PGUSER/
// PGDATABASE) to reuse an existing scratch cluster instead; the
// migration + fixtures are still (re)applied there.
// Output: db/tests/authz-coverage-results.json (counts per
// actor/op/table, failures, skips, every outcome). Exit 1 on any
// failure, 2 when PostgreSQL bootstrap is unavailable.
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ACTORS, OPS, TABLES, buildMatrix } from "./authz-matrix.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, "..", "..");
const PG_BIN = process.env.CD_PG_BIN || "/usr/lib/postgresql/16/bin";
const PSQL = path.join(PG_BIN, "psql");

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const CR = "33333333-3333-4333-8333-333333333333";
const ADMIN = "44444444-4444-4444-8444-444444444444";
const SUPER = "55555555-5555-4555-8555-555555555555";
const BLOCKED = "66666666-6666-4666-8666-666666666666";
const DELETED = "77777777-7777-4777-8777-777777777777";
const NONE = "99999999-9999-4999-8999-999999999999";
const IDENTITY = {
  anonymous: null, student_a: A, student_b: B, cr: CR,
  admin: ADMIN, super_admin: SUPER, blocked: BLOCKED,
  soft_deleted: DELETED,
};
const MODS = ["cr", "admin", "super_admin"];
const fid = (n) => `a0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const sid = (prefix, n) => `${prefix}0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
// Fixture target row per table (fixtures-synthetic.sql).
const TARGET = {
  achievements: fid(121), admin_audit_logs: fid(331),
  app_notifications: fid(241), attendance: fid(81),
  campus_events: fid(231), class_teachers: fid(101), classes: fid(61),
  classroom_posts: fid(161), direct_messages: fid(221),
  expenses: fid(131), goals: fid(141), grades: fid(91),
  import_history: fid(321), marketplace_listings: fid(271),
  notes: fid(151), poll_votes: fid(211), polls: fid(201),
  post_bookmarks: fid(191), post_comments: fid(171),
  post_reactions: fid(181), profiles: fid(1), shared_links: fid(311),
  study_room_members: fid(301), study_rooms: fid(291),
  subject_teachers: fid(111), subjects: fid(51), tasks: fid(71),
  teachers: fid(31), terms: fid(41), tutor_profiles: fid(281),
  user_activity_notifications: fid(261), user_blocks: fid(21),
  user_notification_reads: fid(251), user_roles: fid(11),
};
const PROFILE_ROW = { blocked: fid(6), soft_deleted: fid(7) };
// Cells reclassified conditional -> allow in Stage 1.9; both
// scenarios still execute (both expected allow while classified
// allow; if the matrix regresses to conditional, the second
// scenario is expected deny and this harness fails, as it should).
const RECLASSIFIED = new Set([
  ...MODS.flatMap((m) => [
    `${m}|app_notifications|select`, `${m}|campus_events|select`,
    `${m}|post_comments|select`, `${m}|post_reactions|select`,
  ]),
  "super_admin|user_roles|insert", "super_admin|user_roles|update",
  "super_admin|user_roles|delete",
]);

// Actor-owned prerequisites (teacher/subject/term/class) inserted by
// the owner in-transaction, so FK-conditional inserts can qualify
// for every actor and fail against another owner's rows.
const OWNER_INDEX = { [A]: 1, [B]: 2, [CR]: 3, [ADMIN]: 4, [SUPER]: 5, [BLOCKED]: 6, [DELETED]: 7 };
function prereq(owner) {
  const i = OWNER_INDEX[owner];
  const teacher = sid("b", i * 10 + 1), subject = sid("b", i * 10 + 2);
  const term = sid("b", i * 10 + 3), klass = sid("b", i * 10 + 4);
  const setup = [
    `INSERT INTO public.teachers (id,user_id,first_name,last_name) VALUES ('${teacher}','${owner}','Coverage','Teacher')`,
    `INSERT INTO public.subjects (id,user_id,name,teacher_id) VALUES ('${subject}','${owner}','Coverage Subject','${teacher}')`,
    `INSERT INTO public.terms (id,user_id,name,start_date,end_date) VALUES ('${term}','${owner}','Coverage Term','2026-01-01','2026-06-30')`,
    `INSERT INTO public.classes (id,user_id,subject_id,day,start_time,end_time) VALUES ('${klass}','${owner}','${subject}',1,'09:00','10:30')`,
  ];
  return { teacher, subject, term, klass, setup };
}

function ctx(actor) {
  const uid = IDENTITY[actor];
  const claimed = uid || A; // anonymous attempts claim A's identity columns
  const other = claimed === A ? B : A;
  return { actor, uid, claimed, other, mine: prereq(claimed), theirs: prereq(other) };
}
const q = (s) => `'${s}'`;
const ret = (sql) => `${sql} RETURNING id`;

// ---- SELECT scenarios -------------------------------------------------
function selectAttempt(table, c, variant) {
  const t = TARGET[table];
  const direct = (id) =>
    `SELECT count(*) = 1 FROM public.${table} WHERE id = '${id}'`;
  if (variant === "qualifying" || variant === "nonqualifying") {
    const qual = variant === "qualifying";
    switch (table) {
      case "app_notifications": return { setup: [], sql: direct(qual ? fid(241) : fid(242)) };
      case "campus_events": {
        const ev = sid("c", 1);
        return { setup: qual ? [] : [
          `INSERT INTO public.campus_events (id,created_by,title,event_date,faculty,is_global) VALUES ('${ev}','${CR}','Coverage CSE Event','2026-02-02','CSE',false)`],
          sql: direct(qual ? fid(231) : ev) };
      }
      case "classroom_posts": return { setup: [], sql: direct(qual ? fid(161) : fid(162)) };
      case "marketplace_listings": return { setup: [], sql: direct(qual ? fid(271) : fid(272)) };
      case "tutor_profiles": {
        const it = sid("c", 2);
        return { setup: qual ? [] : [
          `INSERT INTO public.tutor_profiles (id,user_id,tutor_name,is_active) VALUES ('${it}','${BLOCKED}','Coverage Inactive Tutor',false)`],
          sql: direct(qual ? fid(281) : it) };
      }
      case "post_comments": case "post_reactions": {
        if (qual) return { setup: [], sql: direct(t) };
        // Non-qualifying: a row on a post the actor cannot view.
        // student_a: B's private post; everyone else: A's private
        // post 162 (moderators can view it: reclassified allow).
        const rowId = sid("c", table === "post_comments" ? 3 : 4);
        if (c.actor === "student_a") {
          const post = sid("c", 5);
          const row = table === "post_comments"
            ? `INSERT INTO public.post_comments (id,user_id,post_id,content) VALUES ('${rowId}','${B}','${post}','Coverage private comment')`
            : `INSERT INTO public.post_reactions (id,user_id,post_id,emoji) VALUES ('${rowId}','${B}','${post}','🔥')`;
          return { setup: [
            `INSERT INTO public.classroom_posts (id,user_id,content,faculty,semester,visibility,is_published,share_slug) VALUES ('${post}','${B}','Coverage private B post','FBA',3,'admin',true,'cov-private-b')`,
            row], sql: direct(rowId) };
        }
        const row = table === "post_comments"
          ? `INSERT INTO public.post_comments (id,user_id,post_id,content) VALUES ('${rowId}','${A}','${fid(162)}','Coverage private comment')`
          : `INSERT INTO public.post_reactions (id,user_id,post_id,emoji) VALUES ('${rowId}','${A}','${fid(162)}','🔥')`;
        return { setup: [row], sql: direct(rowId) };
      }
      case "profiles":
        return qual
          ? { setup: [], sql: `SELECT (cd_private.public_profile('${A}') ->> 'name') = 'Synthetic A' AND (cd_private.public_profile('${A}') ->> 'email') IS NULL` }
          : { setup: [], sql: direct(fid(1)) };
      case "shared_links":
        return { setup: [], sql: `SELECT (cd_private.shared_link_by_token('${qual ? "synthetic-token-a" : "synthetic-token-expired"}') ->> 'title') = 'Synthetic Share'` };
      case "system_settings":
        return qual
          ? { setup: [], sql: "SELECT cd_private.maintenance_mode() IS NOT NULL" }
          : { setup: [], sql: "SELECT count(*) = 1 FROM public.system_settings WHERE key = 'maintenance_mode'" };
      case "poll_votes":
        return qual
          ? { setup: [], sql: `SELECT COALESCE((SELECT votes = 1 FROM cd_private.poll_vote_counts('${fid(201)}')), false)` }
          : { setup: [], sql: direct(fid(211)) };
      default: throw new Error(`no conditional select design for ${table}`);
    }
  }
  // Standard (allow/deny) select.
  if (table === "profiles" && PROFILE_ROW[c.actor])
    return { setup: [], sql: direct(PROFILE_ROW[c.actor]) };
  if (table === "shared_links" && ["blocked", "soft_deleted"].includes(c.actor))
    return { setup: [], sql: "SELECT (cd_private.shared_link_by_token('synthetic-token-a') ->> 'title') = 'Synthetic Share'" };
  if (table === "system_settings") {
    if (["blocked", "soft_deleted"].includes(c.actor))
      return { setup: [], sql: "SELECT cd_private.maintenance_mode() IS NOT NULL" };
    return { setup: [], sql: "SELECT count(*) = 1 FROM public.system_settings WHERE key = 'maintenance_mode'" };
  }
  return { setup: [], sql: direct(t) };
}

// ---- INSERT scenarios -------------------------------------------------
function insertAttempt(table, c, variant) {
  const u = c.claimed, tag = c.actor;
  const qual = variant === "qualifying";
  const nonqual = variant === "nonqualifying";
  const fk = (mineCols, theirCols) => {
    // FK-conditional tables: qualifying uses actor-owned prereqs,
    // non-qualifying another owner's, standard (deny actors) own.
    if (nonqual) return { setup: c.theirs.setup, cols: theirCols };
    return { setup: c.mine.setup, cols: mineCols };
  };
  switch (table) {
    case "subjects": {
      if (nonqual) return { setup: c.theirs.setup, sql: ret(`INSERT INTO public.subjects (user_id,name,teacher_id) VALUES ('${u}','Coverage Subject','${c.theirs.teacher}')`) };
      return { setup: [], sql: ret(`INSERT INTO public.subjects (user_id,name,teacher_id) VALUES ('${u}','Coverage Subject',NULL)`) };
    }
    case "tasks": {
      if (nonqual) return { setup: c.theirs.setup, sql: ret(`INSERT INTO public.tasks (user_id,subject_id,title,due_date) VALUES ('${u}','${c.theirs.subject}','Coverage Task','2026-02-01')`) };
      return { setup: [], sql: ret(`INSERT INTO public.tasks (user_id,subject_id,title,due_date) VALUES ('${u}',NULL,'Coverage Task','2026-02-01')`) };
    }
    case "classes": { const f = fk(c.mine.subject, c.theirs.subject);
      return { setup: f.setup, sql: ret(`INSERT INTO public.classes (user_id,subject_id,day,start_time,end_time) VALUES ('${u}','${f.cols}',2,'11:00','12:00')`) }; }
    case "grades": { const f = nonqual
        ? { setup: [...c.mine.setup, ...c.theirs.setup], subject: c.theirs.subject, term: c.mine.term }
        : { setup: c.mine.setup, subject: c.mine.subject, term: c.mine.term };
      return { setup: f.setup, sql: ret(`INSERT INTO public.grades (user_id,subject_id,term_id,date,value) VALUES ('${u}','${f.subject}','${f.term}','2026-01-06',80)`) }; }
    case "attendance": { const f = fk(c.mine.subject, c.theirs.subject);
      return { setup: f.setup, sql: ret(`INSERT INTO public.attendance (user_id,subject_id,class_id,date,status) VALUES ('${u}','${f.cols}',NULL,'2026-01-05','present')`) }; }
    case "class_teachers": { const f = nonqual
        ? { setup: c.theirs.setup, klass: c.theirs.klass, teacher: c.theirs.teacher }
        : { setup: c.mine.setup, klass: c.mine.klass, teacher: c.mine.teacher };
      return { setup: f.setup, sql: ret(`INSERT INTO public.class_teachers (user_id,class_id,teacher_id) VALUES ('${u}','${f.klass}','${f.teacher}')`) }; }
    case "subject_teachers": { const f = nonqual
        ? { setup: c.theirs.setup, subject: c.theirs.subject, teacher: c.theirs.teacher }
        : { setup: c.mine.setup, subject: c.mine.subject, teacher: c.mine.teacher };
      return { setup: f.setup, sql: ret(`INSERT INTO public.subject_teachers (user_id,subject_id,teacher_id) VALUES ('${u}','${f.subject}','${f.teacher}')`) }; }
    case "import_history": {
      if (nonqual) return { setup: [], sql: ret(`INSERT INTO public.import_history (user_id,shared_link_id) VALUES ('${u}','${NONE}')`) };
      if (qual) { const link = sid("d", 1);
        return { setup: [`INSERT INTO public.shared_links (id,user_id,title,token,share_code,data,expires_at) VALUES ('${link}','${A}','Coverage Share','cov-import-token-${tag}','cov-import-code-${tag}','{}'::jsonb, now() + interval '1 day')`],
          sql: ret(`INSERT INTO public.import_history (user_id,shared_link_id) VALUES ('${u}','${link}')`) }; }
      return { setup: [], sql: ret(`INSERT INTO public.import_history (user_id,shared_link_id) VALUES ('${u}','${fid(311)}')`) };
    }
    case "poll_votes": {
      if (nonqual) return { setup: [], sql: ret(`INSERT INTO public.poll_votes (poll_id,voter_id,option_index) VALUES ('${NONE}','${u}',0)`) };
      const poll = sid("d", 2);
      return { setup: [`INSERT INTO public.polls (id,user_id,question,options,share_code) VALUES ('${poll}','${B}','Coverage poll?','["yes","no"]'::jsonb,'cov-poll-${tag}')`],
        sql: ret(`INSERT INTO public.poll_votes (poll_id,voter_id,option_index) VALUES ('${poll}','${u}',0)`) };
    }
    case "post_bookmarks": case "post_comments": case "post_reactions": {
      const make = (post) => table === "post_bookmarks"
        ? ret(`INSERT INTO public.post_bookmarks (user_id,post_id) VALUES ('${u}','${post}')`)
        : table === "post_comments"
          ? ret(`INSERT INTO public.post_comments (user_id,post_id,content) VALUES ('${u}','${post}','Coverage comment')`)
          : ret(`INSERT INTO public.post_reactions (user_id,post_id,emoji) VALUES ('${u}','${post}','🔥')`);
      if (nonqual) {
        if (MODS.includes(c.actor)) return { setup: [], sql: make(NONE) };
        if (c.actor === "student_a") { const post = sid("d", 3);
          return { setup: [`INSERT INTO public.classroom_posts (id,user_id,content,faculty,semester,visibility,is_published,share_slug) VALUES ('${post}','${B}','Coverage private B post','FBA',3,'admin',true,'cov-private-b-ins')`],
            sql: make(post) }; }
        return { setup: [], sql: make(fid(162)) };
      }
      if (qual) { const post = sid("d", 4);
        return { setup: [`INSERT INTO public.classroom_posts (id,user_id,content,faculty,semester,visibility,is_published,share_slug) VALUES ('${post}','${A}','Coverage visible post','FBA',3,'everyone',true,'cov-visible-${tag}')`],
          sql: make(post) }; }
      return { setup: [], sql: make(fid(161)) };
    }
    case "user_notification_reads": {
      if (nonqual) return { setup: [], sql: ret(`INSERT INTO public.user_notification_reads (user_id,notification_id) VALUES ('${u}','${MODS.includes(c.actor) ? NONE : fid(242)}')`) };
      if (qual) { const n = sid("d", 5);
        return { setup: [`INSERT INTO public.app_notifications (id,created_by,title,content,is_active) VALUES ('${n}','${ADMIN}','Coverage Notice','coverage body',true)`],
          sql: ret(`INSERT INTO public.user_notification_reads (user_id,notification_id) VALUES ('${u}','${n}')`) }; }
      return { setup: [], sql: ret(`INSERT INTO public.user_notification_reads (user_id,notification_id) VALUES ('${u}','${fid(241)}')`) };
    }
    case "user_activity_notifications": {
      if (nonqual) return { setup: [], sql: ret(`INSERT INTO public.user_activity_notifications (user_id,actor_id,type) VALUES ('${c.other}','${u}','coverage')`) };
      return { setup: [], sql: `SELECT cd_private.create_activity_notification('${c.other}','coverage') IS NOT NULL` };
    }
    case "user_roles": {
      // admin: qualifying grants cr, non-qualifying grants
      // super_admin. super_admin (reclassified allow): both grants.
      const role = variant === "nonqualifying" || (c.actor === "super_admin" && qual)
        ? "super_admin" : "cr";
      return { setup: [], sql: ret(`INSERT INTO public.user_roles (user_id,role) VALUES ('${B}','${role}')`) };
    }
    case "profiles": {
      if (c.actor === "anonymous")
        return { setup: [], sql: ret(`INSERT INTO public.profiles (user_id,name) VALUES ('${NONE}','Coverage Anon')`) };
      if (["blocked", "soft_deleted"].includes(c.actor))
        // Own profile exists; RLS (ok() false) denies before the
        // unique(user_id) conflict. Deleting it in setup would
        // wrongly un-delete the soft_deleted actor.
        return { setup: [], sql: ret(`INSERT INTO public.profiles (user_id,name) VALUES ('${u}','Coverage')`) };
      return { setup: [`DELETE FROM public.profiles WHERE user_id = '${u}'`],
        sql: ret(`INSERT INTO public.profiles (user_id,name) VALUES ('${u}','Coverage')`) };
    }
    default: break;
  }
  const standard = {
    achievements: `INSERT INTO public.achievements (user_id,achievement_key) VALUES ('${u}','cov_${tag}')`,
    admin_audit_logs: `INSERT INTO public.admin_audit_logs (admin_id,action,target_type) VALUES ('${u}','coverage','user')`,
    app_notifications: `INSERT INTO public.app_notifications (created_by,title,content) VALUES ('${u}','Coverage Notice','coverage body')`,
    campus_events: `INSERT INTO public.campus_events (created_by,title,event_date,is_global) VALUES ('${u}','Coverage Event','2026-02-02',true)`,
    classroom_posts: `INSERT INTO public.classroom_posts (user_id,content,faculty,semester,visibility,is_published,share_slug) VALUES ('${u}','Coverage post','FBA',3,'everyone',true,'cov-post-${tag}')`,
    direct_messages: `INSERT INTO public.direct_messages (sender_id,receiver_id,content) VALUES ('${u}','${c.other}','Coverage message')`,
    expenses: `INSERT INTO public.expenses (user_id,amount,category) VALUES ('${u}',10,'coverage')`,
    goals: `INSERT INTO public.goals (user_id,title,target,current) VALUES ('${u}','Coverage Goal',10,1)`,
    marketplace_listings: `INSERT INTO public.marketplace_listings (user_id,title,price,status) VALUES ('${u}','Coverage Listing',100,'active')`,
    notes: `INSERT INTO public.notes (user_id,title,content) VALUES ('${u}','Coverage Note','coverage body')`,
    polls: `INSERT INTO public.polls (user_id,question,options,share_code) VALUES ('${u}','Coverage poll?','["yes","no"]'::jsonb,'cov-poll-std-${tag}')`,
    shared_links: `INSERT INTO public.shared_links (user_id,title,token,share_code,data,expires_at) VALUES ('${u}','Coverage Share','cov-token-${tag}','cov-code-${tag}','{}'::jsonb, now() + interval '1 day')`,
    study_room_members: `INSERT INTO public.study_room_members (room_id,user_id) VALUES ('${fid(291)}','${CR}')`,
    study_rooms: `INSERT INTO public.study_rooms (created_by,name,invite_code) VALUES ('${u}','Coverage Room','cov-room-${tag}')`,
    teachers: `INSERT INTO public.teachers (user_id,first_name,last_name) VALUES ('${u}','Coverage','Teacher')`,
    terms: `INSERT INTO public.terms (user_id,name,start_date,end_date) VALUES ('${u}','Coverage Term','2026-01-01','2026-06-30')`,
    user_blocks: `INSERT INTO public.user_blocks (user_id,reason,blocked_by) VALUES ('${B}','coverage block','${u}')`,
  };
  if (table === "tutor_profiles") {
    // unique(user_id) (Stage 1.9 G17): clear the actor's existing
    // tutor row in setup so an allowed insert is not a duplicate.
    const setup = c.uid && !["blocked", "soft_deleted"].includes(c.actor)
      ? [`DELETE FROM public.tutor_profiles WHERE user_id = '${u}'`] : [];
    return { setup, sql: ret(`INSERT INTO public.tutor_profiles (user_id,tutor_name,is_active) VALUES ('${u}','Coverage Tutor',true)`) };
  }
  if (table === "system_settings")
    return { setup: [], sql: `INSERT INTO public.system_settings (key,value,updated_by) VALUES ('cov_${tag}','{"enabled": false}'::jsonb,'${u}') RETURNING key` };
  if (!standard[table]) throw new Error(`no insert design for ${table}`);
  return { setup: [], sql: ret(standard[table]) };
}

// ---- UPDATE / DELETE scenarios ---------------------------------------
const UPDATE_SET = {
  achievements: "achievement_key = 'cov2'", admin_audit_logs: "action = 'cov2'",
  app_notifications: "title = 'Coverage'", attendance: "notes = 'coverage'",
  campus_events: "title = 'Coverage'", class_teachers: "teacher_id = teacher_id",
  classes: "notes = 'coverage'", classroom_posts: "content = 'Coverage'",
  direct_messages: "is_read = true", expenses: "amount = 101",
  goals: "title = 'Coverage'", grades: "notes = 'coverage'",
  import_history: "imported_at = now()",
  marketplace_listings: "title = 'Coverage'", notes: "title = 'Coverage'",
  poll_votes: "option_index = 1", polls: "question = 'Coverage?'",
  post_bookmarks: "post_id = post_id", post_comments: "content = 'Coverage'",
  post_reactions: "emoji = '😢'", profiles: "name = 'Coverage'",
  shared_links: "title = 'Coverage'", study_room_members: "joined_at = now()",
  study_rooms: "name = 'Coverage'", subject_teachers: "subject_id = subject_id",
  subjects: "name = 'Coverage'", tasks: "title = 'Coverage'",
  teachers: "first_name = 'Coverage'", terms: "name = 'Coverage'",
  tutor_profiles: "tutor_name = 'Coverage'",
  user_activity_notifications: "is_read = true",
  user_blocks: "is_active = false",
  user_notification_reads: "read_at = now()",
};
function updateAttempt(table, c, variant) {
  if (table === "system_settings") {
    const updatedBy = variant === "nonqualifying" ? A : c.claimed;
    return { setup: [], sql: `UPDATE public.system_settings SET value = '{"enabled": true}'::jsonb, updated_by = '${updatedBy}' WHERE key = 'maintenance_mode' RETURNING key` };
  }
  if (table === "user_roles") {
    const role = variant === "nonqualifying"
      || (c.actor === "super_admin" && variant === "qualifying")
      ? "super_admin" : "cr";
    return { setup: [], sql: ret(`UPDATE public.user_roles SET role = '${role}' WHERE id = '${fid(11)}'`) };
  }
  const id = table === "profiles" && PROFILE_ROW[c.actor]
    ? PROFILE_ROW[c.actor] : TARGET[table];
  return { setup: [], sql: ret(`UPDATE public.${table} SET ${UPDATE_SET[table]} WHERE id = '${id}'`) };
}
function deleteAttempt(table, c, variant) {
  if (table === "system_settings")
    return { setup: [], sql: "DELETE FROM public.system_settings WHERE key = 'maintenance_mode' RETURNING key" };
  if (table === "user_roles" && variant === "nonqualifying")
    return { setup: [], sql: ret(`DELETE FROM public.user_roles WHERE id = '${fid(15)}'`) };
  const id = table === "profiles" && PROFILE_ROW[c.actor]
    ? PROFILE_ROW[c.actor] : TARGET[table];
  return { setup: [], sql: ret(`DELETE FROM public.${table} WHERE id = '${id}'`) };
}

function scenariosFor(d) {
  const c = ctx(d.actor);
  const build = (variant) => d.op === "select" ? selectAttempt(d.table, c, variant)
    : d.op === "insert" ? insertAttempt(d.table, c, variant)
    : d.op === "update" ? updateAttempt(d.table, c, variant)
    : deleteAttempt(d.table, c, variant);
  const key = `${d.actor}|${d.table}|${d.op}`;
  if (d.decision === "conditional" || RECLASSIFIED.has(key)) {
    return [
      { name: "qualifying", expected: "allow", ...build("qualifying") },
      { name: "nonqualifying",
        expected: d.decision === "conditional" ? "deny" : "allow",
        ...build("nonqualifying") },
    ];
  }
  return [{ name: "standard", expected: d.decision, ...build("standard") }];
}

// ---- PostgreSQL bootstrap ---------------------------------------------
function sh(cmd, args, opts = {}) {
  return spawnSync(cmd, args, { encoding: "utf8", ...opts });
}
function bootstrap() {
  if (process.env.CD_COVERAGE_PGHOST) {
    return { host: process.env.CD_COVERAGE_PGHOST,
      port: process.env.CD_COVERAGE_PGPORT || "5432",
      user: process.env.CD_COVERAGE_PGUSER || "postgres",
      db: process.env.CD_COVERAGE_PGDATABASE || "cd_test", cleanup: () => {} };
  }
  if (!existsSync(path.join(PG_BIN, "initdb")))
    throw new Error(`initdb not found in ${PG_BIN}`);
  const dir = mkdtempSync(path.join(tmpdir(), "cd-authz-coverage-"));
  const data = path.join(dir, "data"), sock = path.join(dir, "sock");
  const port = String(54400 + (process.pid % 400));
  const asRoot = typeof process.getuid === "function" && process.getuid() === 0;
  const runPg = (bin, args) => asRoot
    ? sh("su", ["postgres", "-c",
        [path.join(PG_BIN, bin), ...args].map((a) => `'${a}'`).join(" ")])
    : sh(path.join(PG_BIN, bin), args);
  try {
    execFileSync("mkdir", ["-p", data, sock]);
    if (asRoot) execFileSync("chown", ["-R", "postgres:postgres", dir]);
    let r = runPg("initdb", ["-D", data, "-U", "postgres", "--auth=trust"]);
    if (r.status !== 0) throw new Error(`initdb failed: ${r.stderr || r.stdout}`);
    r = runPg("pg_ctl", ["-D", data, "-o", `-k ${sock} -p ${port} -c listen_addresses=''`,
      "-l", path.join(dir, "log"), "start"]);
    if (r.status !== 0) throw new Error(`pg_ctl start failed: ${r.stderr || r.stdout}`);
  } catch (e) {
    rmSync(dir, { recursive: true, force: true });
    throw e;
  }
  const cleanup = () => {
    runPg("pg_ctl", ["-D", data, "-m", "immediate", "stop"]);
    rmSync(dir, { recursive: true, force: true });
  };
  const conn = { host: sock, port, user: "postgres", db: "cd_test", cleanup };
  const created = psql(conn, "postgres", "CREATE DATABASE cd_test");
  if (!created.ok) { cleanup(); throw new Error(`createdb failed: ${created.raw}`); }
  return conn;
}
function psql(conn, db, input, file) {
  const args = ["-X", "-q", "-v", "ON_ERROR_STOP=1", "-At", "-F", "|",
    "-h", conn.host, "-p", String(conn.port), "-U", conn.user, "-d", db];
  if (file) args.push("-f", file);
  const r = sh(PSQL, args, { input: file ? undefined : input });
  return { ok: r.status === 0, stdout: r.stdout || "",
    stderr: r.stderr || "", raw: `${r.stdout || ""}${r.stderr || ""}`.trim() };
}

function runOutcome(conn, d, s) {
  const identity = IDENTITY[d.actor]
    ? `SELECT set_config('app.user_id', '${IDENTITY[d.actor]}', true);`
    : "SELECT set_config('app.user_id', '', true);";
  const script = [
    "\\set VERBOSITY verbose", "BEGIN;",
    ...s.setup.map((x) => `${x};`),
    "SET ROLE cd_runtime;", identity,
    "SELECT '__CD_COV__';", `${s.sql};`, "ROLLBACK;", "",
  ].join("\n");
  const r = psql(conn, conn.db, script);
  if (!r.ok) {
    const m = r.stderr.match(/ERROR:\s+([0-9A-Z]{5}):\s*(.*)/);
    const sqlstate = m ? m[1] : "unknown";
    return { actual: sqlstate === "42501" ? "deny" : "error",
      detail: `${sqlstate}: ${m ? m[2] : r.stderr.split("\n")[0]}` };
  }
  const lines = r.stdout.split("\n");
  const after = lines.slice(lines.indexOf("__CD_COV__") + 1)
    .filter((l) => l !== "");
  const value = after.length ? after[after.length - 1] : "";
  const actual = value === "" || value === "f" || value === "0"
    ? "deny" : "allow";
  return { actual, detail: value ? `returned ${value}` : "no row returned" };
}

// ---- Main ---------------------------------------------------------------
const matrix = buildMatrix();
let conn;
try {
  conn = bootstrap();
  for (const f of ["db/migrations/0002_canonical.sql",
                   "db/tests/fixtures-synthetic.sql"]) {
    const r = psql(conn, conn.db, null, path.join(ROOT, f));
    if (!r.ok) throw new Error(`apply ${f} failed: ${r.raw.split("\n")[0]}`);
  }
} catch (e) {
  console.log(`NOT VERIFIED: ${e.message}`);
  if (conn) conn.cleanup();
  process.exit(2);
}

const outcomes = [], failures = [], skips = [];
try {
  for (const d of matrix.decisions) {
    let scenarios;
    try { scenarios = scenariosFor(d); } catch (e) {
      skips.push({ ...d, scenario: "standard", reason: e.message });
      continue;
    }
    for (const s of scenarios) {
      const { actual, detail } = runOutcome(conn, d, s);
      const status = actual === s.expected ? "pass" : "fail";
      const outcome = { actor: d.actor, table: d.table, op: d.op,
        decision: d.decision, scope: d.scope, scenario: s.name,
        expected: s.expected, actual, status };
      outcomes.push(outcome);
      if (status === "fail")
        failures.push({ ...outcome, detail, sql: s.sql, setup: s.setup });
    }
  }
} finally {
  conn.cleanup();
}

const tally = (rows) => ({
  outcomes: rows.length,
  pass: rows.filter((r) => r.status === "pass").length,
  fail: rows.filter((r) => r.status === "fail").length,
  skip: 0,
});
const group = (key, values) => Object.fromEntries(values.map((v) => {
  const t = tally(outcomes.filter((o) => o[key] === v));
  t.skip = skips.filter((s) => s[key] === v).length;
  return [v, t];
}));
const results = {
  stage: "1.9-g15",
  generated: new Date().toISOString(),
  matrix: { decisions: matrix.total, counts: matrix.counts,
    actors: ACTORS, ops: OPS, tables: TABLES },
  totals: { decisions: matrix.total, outcomes: outcomes.length,
    pass: outcomes.filter((o) => o.status === "pass").length,
    fail: failures.length, skip: skips.length,
    conditionalDecisions: matrix.counts.conditional,
    secondScenarios: outcomes.length - matrix.total },
  byActor: group("actor", ACTORS),
  byOp: group("op", OPS),
  byTable: group("table", TABLES),
  failures, skips, outcomes,
};
const outArg = process.argv.indexOf("--out");
const outPath = outArg >= 0 ? process.argv[outArg + 1]
  : path.join(HERE, "authz-coverage-results.json");
if (process.argv.includes("--stdout")) {
  console.log(JSON.stringify(results, null, 2));
} else {
  writeFileSync(outPath, JSON.stringify(results, null, 2) + "\n");
}
console.log(`authz coverage: ${results.totals.outcomes} outcomes `
  + `(${matrix.total} decisions + ${results.totals.secondScenarios} second scenarios), `
  + `${results.totals.pass} pass, ${results.totals.fail} fail, `
  + `${results.totals.skip} skip -> ${outPath}`);
for (const f of failures)
  console.log(`FAIL ${f.actor} ${f.table} ${f.op} ${f.scenario}: `
    + `expected ${f.expected}, actual ${f.actual} :: ${f.detail}`);
process.exit(failures.length ? 1 : 0);
