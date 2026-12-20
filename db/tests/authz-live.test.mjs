// Stage 1.7 representative live RLS tests against a LOCAL scratch
// PostgreSQL (socket only). Prereqs: 0002_canonical.sql applied and
// fixtures-synthetic.sql loaded by the migration owner; this script
// connects as that owner (PGHOST/PGPORT/PGUSER/PGDATABASE or
// CD_ADMIN_URL) and SET ROLE cd_runtime per check, with
// transaction-local app.user_id. Every check rolls back.
//   PGHOST=/tmp/cd-pg PGPORT=54399 PGUSER=postgres PGDATABASE=cd_test \
//     node db/tests/authz-live.test.mjs
// Exits 2 with NOT VERIFIED when psql/connection is unavailable.
import { execFileSync } from "node:child_process";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const CR = "33333333-3333-4333-8333-333333333333";
const ADMIN = "44444444-4444-4444-8444-444444444444";
const SUPER = "55555555-5555-4555-8555-555555555555";
const BLOCKED = "66666666-6666-4666-8666-666666666666";
const DELETED = "77777777-7777-4777-8777-777777777777";
const POST = "a0000000-0000-4000-8000-000000000161";
const PRIVATE_POST = "a0000000-0000-4000-8000-000000000162";
const SUBJECT_A = "a0000000-0000-4000-8000-000000000051";

let pass = 0, fail = 0;
function run(sql) {
  const args = ["-X", "-q", "-v", "ON_ERROR_STOP=1", "-At", "-F", "|"];
  if (process.env.CD_ADMIN_URL) args.push(process.env.CD_ADMIN_URL);
  try {
    const out = execFileSync(process.env.CD_PSQL || "psql", args,
      { input: sql, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] });
    return { ok: true, out: out.trim() };
  } catch (e) {
    return { ok: false, out: String(e.stderr || e.stdout || e.message).trim() };
  }
}
// Run one statement as cd_runtime with the given app.user_id (null =
// anonymous session, identity unset). Returns last output line.
function as(actor, statement) {
  const identity = actor
    ? `SELECT set_config('app.user_id', '${actor}', true);` : "";
  const r = run(`BEGIN;\nSET ROLE cd_runtime;\n${identity}\nSELECT '__CD_MARKER__';\n${statement};\nROLLBACK;`);
  const lines = r.out.split("\n").filter(Boolean);
  const after = lines.slice(lines.indexOf("__CD_MARKER__") + 1);
  return { ok: r.ok, value: after.length ? after[after.length - 1] : "", raw: r.out };
}
function owner(statement) {
  const r = run(`${statement};`);
  const lines = r.out.split("\n").filter(Boolean);
  return { ok: r.ok, value: lines.length ? lines[lines.length - 1] : "", raw: r.out };
}
function check(name, cond, detail = "") {
  console.log(`${cond ? "PASS" : "FAIL"} ${name}${cond ? "" : ` :: ${detail}`}`);
  cond ? pass++ : fail++;
}
const count = (actor, sql) => {
  const r = as(actor, `SELECT count(*) FROM (${sql}) s`);
  return r.ok ? Number(r.value) : -1;
};

const probe = owner("SELECT 1");
if (!probe.ok) {
  console.log(`NOT VERIFIED: cannot connect via psql (${probe.raw.split("\n")[0]})`);
  process.exit(2);
}

// Structure: 35 tables, RLS enable+force, policies, roles, grants.
check("35 public tables", owner(
  "SELECT count(*) FROM pg_tables WHERE schemaname='public'").value === "35");
check("RLS ENABLE+FORCE 35/35", owner(
  `SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
   WHERE n.nspname='public' AND c.relkind='r' AND c.relrowsecurity AND c.relforcerowsecurity`).value === "35");
check("125 cd_app policies", owner(
  "SELECT count(*) FROM pg_policies WHERE schemaname='public' AND roles::text LIKE '%cd_app%'").value === "125");
check("10 public enums", owner(
  `SELECT count(*) FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace
   WHERE n.nspname='public' AND t.typtype='e'`).value === "10");
check("roles: cd_app NOLOGIN, cd_runtime/cd_auth LOGIN, none BYPASSRLS/super", owner(
  `SELECT count(*) FROM pg_roles WHERE (rolname='cd_app' AND NOT rolcanlogin)
     OR (rolname IN ('cd_runtime','cd_auth') AND rolcanlogin)
     AND NOT rolbypassrls AND NOT rolsuper`).value === "3"
  && owner(`SELECT count(*) FROM pg_roles WHERE rolname IN ('cd_app','cd_runtime','cd_auth')
     AND (rolbypassrls OR rolsuper OR rolcreatedb OR rolcreaterole)`).value === "0");
check("runtime owns no public tables", owner(
  `SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
   WHERE n.nspname='public' AND c.relkind='r'
     AND pg_get_userbyid(c.relowner) IN ('cd_app','cd_runtime','cd_auth')`).value === "0");
check("user_blocks has no unique(user_id), has is_active", owner(
  `SELECT count(*) FROM pg_constraint con JOIN pg_class rel ON rel.oid=con.conrelid
   WHERE rel.relname='user_blocks' AND con.contype='u'`).value === "0"
  && owner(`SELECT count(*) FROM information_schema.columns
     WHERE table_name='user_blocks' AND column_name='is_active'`).value === "1");
check("system_settings maintenance canonical + updated_by", owner(
  `SELECT value::text FROM public.system_settings WHERE key='maintenance_mode'`).value === '{"enabled": false}'
  && owner(`SELECT count(*) FROM information_schema.columns
     WHERE table_name='system_settings' AND column_name='updated_by'`).value === "1");
check("fixtures: every table non-empty (sample counts)", owner(
  `SELECT (SELECT count(*) FROM profiles) || '/' || (SELECT count(*) FROM user_roles)
     || '/' || (SELECT count(*) FROM classroom_posts)`).value === "7/7/3");

// Owner-only + cross-owner FK.
check("A reads own task, B reads none", count(A, "SELECT id FROM tasks") === 1
  && count(B, "SELECT id FROM tasks") === 0);
check("anonymous reads no tasks", count(null, "SELECT id FROM tasks") === 0);
check("B insert task with A's subject denied", !as(B,
  `INSERT INTO tasks (user_id, subject_id, title, due_date) VALUES ('${B}','${SUBJECT_A}','x','2026-02-01')`).ok);
check("A insert own task ok", as(A,
  `INSERT INTO tasks (user_id, subject_id, title, due_date) VALUES ('${A}','${SUBJECT_A}','x','2026-02-01') RETURNING id`).ok);
check("B update/delete A task affects 0 rows",
  as(B, "UPDATE tasks SET title='x' RETURNING id").value === ""
  && as(B, "DELETE FROM tasks RETURNING id").value === "");
check("admin cannot read A tasks (owner-only)", count(ADMIN, "SELECT id FROM tasks") === 0);

// Blocked / soft-deleted / expired-block history.
check("A not blocked despite expired+inactive history",
  as(A, `SELECT cd_private.is_blocked('${A}')`).value === "f");
check("BLOCKED is_blocked true, own profile readable, subjects denied",
  as(BLOCKED, `SELECT cd_private.is_blocked('${BLOCKED}')`).value === "t"
  && count(BLOCKED, "SELECT id FROM profiles") === 1
  && count(BLOCKED, "SELECT id FROM subjects") === 0
  && !as(BLOCKED, `INSERT INTO subjects (user_id,name) VALUES ('${BLOCKED}','x')`).ok);
check("DELETED own profile readable, tasks denied",
  count(DELETED, "SELECT id FROM profiles") === 1
  && count(DELETED, "SELECT id FROM tasks") === 0);
check("profile protected columns not updatable by owner",
  !as(A, `UPDATE profiles SET is_soft_deleted=true WHERE user_id='${A}'`).ok);
check("B direct profile read of A denied; public projection hides email",
  count(B, `SELECT id FROM profiles WHERE user_id='${A}'`) === 0
  && as(B, `SELECT cd_private.public_profile('${A}') ->> 'email' IS NULL`).value === "t"
  && as(B, `SELECT cd_private.public_profile('${A}') ->> 'name'`).value === "Synthetic A");

// Classroom visibility + moderation.
check("B sees published matching post, not private/scheduled",
  count(B, "SELECT id FROM classroom_posts") === 1);
check("CR sees all 3 posts (moderation)", count(CR, "SELECT id FROM classroom_posts") === 3);
check("B comment on private post denied", !as(B,
  `INSERT INTO post_comments (user_id, post_id, content) VALUES ('${B}','${PRIVATE_POST}','x')`).ok);
check("B comment on visible post ok", as(B,
  `INSERT INTO post_comments (user_id, post_id, content) VALUES ('${B}','${POST}','x') RETURNING id`).ok);
check("CR can delete A post, B cannot",
  as(CR, `DELETE FROM classroom_posts WHERE id='${POST}' RETURNING id`).value === POST
  && as(B, `DELETE FROM classroom_posts WHERE id='${POST}' RETURNING id`).value === "");

// DM sender/receiver, no admin read, receiver is_read only.
check("DM: A+B read, CR/admin/anon cannot",
  count(A, "SELECT id FROM direct_messages") === 1
  && count(B, "SELECT id FROM direct_messages") === 1
  && count(CR, "SELECT id FROM direct_messages") === 0
  && count(ADMIN, "SELECT id FROM direct_messages") === 0
  && count(null, "SELECT id FROM direct_messages") === 0);
check("DM receiver marks read; receiver cannot edit content",
  as(B, "UPDATE direct_messages SET is_read=true RETURNING is_read").value === "t"
  && !as(B, "UPDATE direct_messages SET content='x'").ok);

// Poll vote privacy + aggregates.
check("poll_votes: voter+poll owner read, CR direct denied, aggregates ok",
  count(A, "SELECT id FROM poll_votes") === 1
  && count(B, "SELECT id FROM poll_votes") === 1
  && count(CR, "SELECT id FROM poll_votes") === 0
  && as(CR, `SELECT votes FROM cd_private.poll_vote_counts('a0000000-0000-4000-8000-000000000201')`).value === "1");

// Notifications recipient-only, no direct insert.
check("activity notification recipient only; direct insert denied; function insert ok",
  count(A, "SELECT id FROM user_activity_notifications") === 1
  && count(B, "SELECT id FROM user_activity_notifications") === 0
  && !as(B, `INSERT INTO user_activity_notifications (user_id, actor_id, type) VALUES ('${A}','${B}','x')`).ok
  && as(B, `SELECT cd_private.create_activity_notification('${A}','comment') IS NOT NULL`).value === "t");

// Shared links token-scoped.
check("shared link: anon token ok, expired null, direct table anon 0",
  as(null, "SELECT cd_private.shared_link_by_token('synthetic-token-a') ->> 'title'").value === "Synthetic Share"
  && as(null, "SELECT cd_private.shared_link_by_token('synthetic-token-expired') IS NULL").value === "t"
  && count(null, "SELECT id FROM shared_links") === 0
  && as(BLOCKED, "SELECT cd_private.shared_link_by_token('synthetic-token-a') IS NULL").value === "t");

// Admin tables: no student direct, admin via role, append-only audit.
check("user_roles: A own only, B cannot read A, student insert denied",
  count(A, "SELECT id FROM user_roles") === 1
  && count(B, `SELECT id FROM user_roles WHERE user_id='${A}'`) === 0
  && !as(A, `INSERT INTO user_roles (user_id, role) VALUES ('${A}','admin')`).ok);
check("admin grants cr but not super_admin; super grants super_admin",
  as(ADMIN, `INSERT INTO user_roles (user_id, role) VALUES ('${B}','cr') RETURNING role`).value === "cr"
  && !as(ADMIN, `INSERT INTO user_roles (user_id, role) VALUES ('${B}','super_admin')`).ok
  && as(SUPER, `INSERT INTO user_roles (user_id, role) VALUES ('${B}','super_admin') RETURNING role`).value === "super_admin");
check("user_blocks: student denied, admin reads, delete denied for admin",
  count(A, "SELECT id FROM user_blocks") === 0
  && count(ADMIN, "SELECT id FROM user_blocks") === 3
  && !as(ADMIN, "DELETE FROM user_blocks").ok);
check("audit: admin append ok, update/delete denied, student read denied",
  as(ADMIN, `INSERT INTO admin_audit_logs (admin_id, action, target_type) VALUES ('${ADMIN}','x','user') RETURNING id`).ok
  && !as(ADMIN, "UPDATE admin_audit_logs SET action='y'").ok
  && !as(ADMIN, "DELETE FROM admin_audit_logs").ok
  && count(A, "SELECT id FROM admin_audit_logs") === 0);
check("system_settings: student direct denied, maintenance fn false, admin update ok",
  count(A, "SELECT key FROM system_settings") === 0
  && as(A, "SELECT cd_private.maintenance_mode()").value === "f"
  && as(ADMIN, `UPDATE system_settings SET value='{"enabled": true}'::jsonb, updated_by='${ADMIN}' WHERE key='maintenance_mode' RETURNING key`).value === "maintenance_mode");

// Marketplace / events / app notifications / tutor / study room.
check("marketplace B sees active only; events+notices authenticated read",
  count(B, "SELECT id FROM marketplace_listings") === 1
  && count(B, "SELECT id FROM campus_events") === 1
  && count(B, "SELECT id FROM app_notifications") === 1
  && count(CR, "SELECT id FROM app_notifications") === 2
  && count(null, "SELECT id FROM campus_events") === 0);
check("student cannot write campus event; CR can",
  !as(A, `INSERT INTO campus_events (created_by,title,event_date) VALUES ('${A}','x','2026-02-02')`).ok
  && as(CR, `INSERT INTO campus_events (created_by,title,event_date) VALUES ('${CR}','x','2026-02-02') RETURNING id`).ok);
check("tutor public function lists active; study room member B reads membership, cannot add",
  as(B, "SELECT count(*) FROM cd_private.public_tutor_profiles()").value === "1"
  && count(B, "SELECT id FROM study_room_members") === 1
  && count(B, "SELECT id FROM study_rooms") === 0
  && !as(B, `INSERT INTO study_room_members (room_id,user_id) VALUES ('a0000000-0000-4000-8000-000000000291','${CR}')`).ok);

// Provisioning + role escalation.
check("provision_user idempotent for new identity", (() => {
  const NEW = "88888888-8888-4888-8888-888888888888";
  const r = run(`BEGIN;\nSET ROLE cd_runtime;\nSELECT set_config('app.user_id','${NEW}',true);\n`
    + `SELECT cd_private.provision_user('Synthetic New', true);\n`
    + `SELECT cd_private.provision_user('Synthetic New', true);\n`
    + `SELECT count(*) FROM profiles WHERE user_id='${NEW}';\nROLLBACK;`);
  const lines = r.out.split("\n").filter(Boolean);
  return r.ok && lines[lines.length - 1] === "1";
})());
check("runtime DDL denied", !as(A, "ALTER TABLE tasks DISABLE ROW LEVEL SECURITY").ok);
check("cd_auth has no public table access (grant check)", owner(
  `SELECT has_table_privilege('cd_auth','public.tasks','SELECT')`).value === "f");

console.log(`authz live: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
