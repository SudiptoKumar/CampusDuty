// Real-DB RLS tests. NOT VERIFIED until run against Karn's Neon dev
// branch: DATABASE_URL=<app login, member of cd_app> \
//   ADMIN_DATABASE_URL=<migration admin> node db/tests/rls-pilot.test.mjs
// Never print connection strings. Seeds two users, cleans up.
import { neon } from "@neondatabase/serverless";

const appUrl = process.env.DATABASE_URL;
const adminUrl = process.env.ADMIN_DATABASE_URL;
if (!appUrl || !adminUrl) {
  console.log("NOT VERIFIED: DATABASE_URL and ADMIN_DATABASE_URL required");
  process.exit(2);
}
const admin = neon(adminUrl);
const app = neon(appUrl);
const A = crypto.randomUUID(), B = crypto.randomUUID(), C = crypto.randomUUID(), D = crypto.randomUUID();
let pass = 0, fail = 0;
const check = (name, ok) => { console.log(`${ok ? "PASS" : "FAIL"} ${name}`); ok ? pass++ : fail++; };
async function asUser(uid, queries) {
  const tx = [app`SELECT set_config('app.user_id', ${uid}, true)`, ...queries];
  return app.transaction(tx);
}
try {
  // G02 effective-privilege assertions on the runtime connection.
  const [who] = await app`SELECT current_user AS u`;
  check("DATABASE_URL connects as cd_runtime", who.u === "cd_runtime");
  const [owner] = await admin`SELECT current_user AS u`;
  check("DIRECT/admin is not cd_runtime/cd_app", owner.u !== "cd_runtime" && owner.u !== "cd_app");
  const roles = await admin`SELECT rolname, rolcanlogin, rolsuper, rolcreatedb,
    rolcreaterole, rolreplication, rolbypassrls, rolinherit
    FROM pg_roles WHERE rolname IN ('cd_app','cd_runtime') ORDER BY rolname`;
  const appRole = roles.find(r => r.rolname === "cd_app");
  const rt = roles.find(r => r.rolname === "cd_runtime");
  check("cd_app NOLOGIN no admin flags", !!appRole && !appRole.rolcanlogin && !appRole.rolsuper
    && !appRole.rolcreatedb && !appRole.rolcreaterole && !appRole.rolreplication && !appRole.rolbypassrls);
  check("cd_runtime LOGIN INHERIT no admin/BYPASSRLS", !!rt && rt.rolcanlogin && rt.rolinherit
    && !rt.rolsuper && !rt.rolcreatedb && !rt.rolcreaterole && !rt.rolreplication && !rt.rolbypassrls);
  const [member] = await admin`SELECT pg_has_role('cd_runtime','cd_app','MEMBER') AS m,
    pg_has_role('cd_runtime','cd_app','USAGE') AS u`;
  check("cd_runtime inherits cd_app", member.m && member.u);
  const owners = await admin`SELECT c.relname, pg_get_userbyid(c.relowner) AS owner
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind = 'r'
      AND c.relname IN ('profiles','subjects','tasks','user_blocks','system_settings')`;
  check("runtime/app own no pilot tables", owners.length === 5
    && owners.every(r => r.owner !== "cd_runtime" && r.owner !== "cd_app"));
  const [priv] = await app`SELECT
    has_schema_privilege('cd_runtime','public','CREATE') AS schema_create,
    has_table_privilege('cd_runtime','profiles','SELECT') AS profiles_select,
    has_table_privilege('cd_runtime','user_blocks','SELECT') AS blocks_select,
    has_table_privilege('cd_runtime','system_settings','SELECT') AS settings_select,
    has_table_privilege('cd_runtime','tasks','TRUNCATE') AS tasks_truncate,
    has_table_privilege('cd_runtime','tasks','REFERENCES') AS tasks_refs`;
  check("effective privileges restricted", !priv.schema_create && priv.profiles_select
    && !priv.blocks_select && !priv.settings_select && !priv.tasks_truncate && !priv.tasks_refs);
  // G06 provisioning idempotent, UUID preserved (same SQL as API).
  const prov = async () => {
    const [, rows] = await asUser(D, [
      app`INSERT INTO profiles (user_id,name) VALUES (${D},'D') ON CONFLICT (user_id) DO NOTHING`,
      app`SELECT id FROM profiles WHERE user_id = ${D}`,
    ]);
    return rows[0]?.id;
  };
  const [d1, d2] = await Promise.all([prov(), prov()]);
  const d3 = await prov();
  check("provisioning idempotent, UUID preserved", !!d1 && d1 === d2 && d2 === d3);
  await admin.transaction([
    admin`INSERT INTO profiles (user_id,name) VALUES (${A},'A'),(${B},'B'),(${C},'C')`,
    admin`UPDATE profiles SET is_shadow_banned=true WHERE user_id=${C}`,
    admin`INSERT INTO user_blocks (user_id, reason) VALUES (${D}, 'synthetic gate test')
      ON CONFLICT (user_id) DO NOTHING`,
  ]);
  const [, subjA] = await asUser(A, [app`INSERT INTO subjects (user_id,name) VALUES (${A},'Math') RETURNING id`]);
  check("A insert own subject", subjA.length === 1);
  const sid = subjA[0].id;
  const [, taskA] = await asUser(A, [app`INSERT INTO tasks (user_id,subject_id,title,due_date) VALUES (${A},${sid},'HW',CURRENT_DATE) RETURNING id`]);
  check("A insert own task with own subject", taskA.length === 1);
  const [, seenByB] = await asUser(B, [app`SELECT id FROM tasks`]);
  check("B cannot read A task", seenByB.length === 0);
  const [, updB] = await asUser(B, [app`UPDATE tasks SET title='x' RETURNING id`]);
  check("B cannot update A task", updB.length === 0);
  const [, delB] = await asUser(B, [app`DELETE FROM tasks RETURNING id`]);
  check("B cannot delete A task", delB.length === 0);
  let assignDenied = false;
  try { await asUser(B, [app`INSERT INTO tasks (user_id,subject_id,title,due_date) VALUES (${B},${sid},'steal',CURRENT_DATE)`]); }
  catch { assignDenied = true; }
  check("B assigning A subject denied", assignDenied);
  const noId = await app`SELECT id FROM tasks`;
  check("missing identity denied (0 rows)", noId.length === 0);
  const [ra, rb] = await Promise.all([
    asUser(A, [app`SELECT user_id FROM subjects`]),
    asUser(B, [app`SELECT user_id FROM subjects`]),
  ]);
  check("concurrent A/B no leakage", ra[1].every(r => r.user_id === A) && rb[1].length === 0);
  let escalateDenied = false;
  try { await app`ALTER TABLE tasks DISABLE ROW LEVEL SECURITY`; } catch { escalateDenied = true; }
  check("role escalation (DDL) denied", escalateDenied);
  const [, blockedRows] = await asUser(C, [app`SELECT id FROM subjects`]);
  let blockedInsertDenied = false;
  try { await asUser(C, [app`INSERT INTO subjects (user_id,name) VALUES (${C},'X')`]); } catch { blockedInsertDenied = true; }
  check("blocked user denied read+insert", blockedRows.length === 0 && blockedInsertDenied);
  const [, dBlocked] = await asUser(D, [app`SELECT cd_is_blocked(${D}::uuid) AS b, cd_maintenance_mode() AS m`]);
  check("user_blocks dependency enforced, maintenance readable", dBlocked[0].b === true && typeof dBlocked[0].m === "boolean");
  const [, retry] = await asUser(A, [app`SELECT id FROM tasks`]);
  check("retry after failures, no contamination", retry.length === 1);
} finally {
  await admin.transaction([
    admin`DELETE FROM tasks WHERE user_id IN (${A},${B},${C},${D})`,
    admin`DELETE FROM subjects WHERE user_id IN (${A},${B},${C},${D})`,
    admin`DELETE FROM user_blocks WHERE user_id IN (${A},${B},${C},${D})`,
    admin`DELETE FROM profiles WHERE user_id IN (${A},${B},${C},${D})`,
  ]).catch(() => {});
}
console.log(`RLS pilot: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
