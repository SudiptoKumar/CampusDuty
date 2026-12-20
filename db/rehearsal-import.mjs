// Campus Duty private real-data rehearsal import (Karn-approved).
// Source: restored Lovable/Supabase dump in an isolated database.
// Target: canonical schema (migrations 0001-0006 applied), empty of
// real data. Reusable for the Neon production branch: point
// SOURCE_DATABASE_URL at a restored-dump database and
// TARGET_DATABASE_URL at the Neon branch (owner connection), apply
// 0001-0006 first, then run: node db/rehearsal-import.mjs
// Output is COUNTS ONLY: no emails, names, UUIDs, hashes, or row data.
import pg from "pg";
import { randomUUID } from "node:crypto";

const TABLES = [
  "profiles","user_roles","teachers","terms","subjects","classes",
  "subject_teachers","class_teachers","grades","attendance","tasks",
  "achievements","expenses","goals","notes","classroom_posts",
  "post_comments","post_reactions","post_bookmarks","polls","poll_votes",
  "direct_messages","campus_events","app_notifications",
  "user_notification_reads","user_activity_notifications",
  "marketplace_listings","tutor_profiles","study_rooms",
  "study_room_members","shared_links","import_history","user_blocks",
  "admin_audit_logs","system_settings",
];
const q = (s) => `"${s.replaceAll('"', '""')}"`;
const src = new pg.Client({ connectionString: process.env.SOURCE_DATABASE_URL });
const dst = new pg.Client({ connectionString: process.env.TARGET_DATABASE_URL });
await src.connect(); await dst.connect();
const out = { checks: [], tables: {} };
const check = (name, pass, detail) => out.checks.push({ name, pass: !!pass, detail });

async function cols(client, schema, table) {
  const r = await client.query(
    `SELECT column_name, data_type FROM information_schema.columns
     WHERE table_schema=$1 AND table_name=$2 ORDER BY ordinal_position`,
    [schema, table]);
  return r.rows;
}
async function count(client, sql) { return Number((await client.query(sql)).rows[0].n); }

// Preflight: target must hold no real data (system_settings seed ok).
const preUsers = await count(dst, `SELECT count(*) n FROM auth."user"`);
const preProfiles = await count(dst, `SELECT count(*) n FROM public.profiles`);
check("target-empty", preUsers === 0 && preProfiles === 0, { preUsers, preProfiles });
if (preUsers || preProfiles) { console.log(JSON.stringify(out, null, 2)); process.exit(1); }

// Source inventory (counts only)
const srcUsers = await count(src, `SELECT count(*) n FROM auth.users`);
const srcBcrypt = await count(src,
  `SELECT count(*) n FROM auth.users WHERE encrypted_password LIKE '$2%'`);
const srcVerified = await count(src,
  `SELECT count(*) n FROM auth.users WHERE email_confirmed_at IS NOT NULL`);
out.source = { authUsers: srcUsers, bcrypt: srcBcrypt, verified: srcVerified };

await dst.query("BEGIN");
try {
  // FK-safe load; replica mode needs superuser (local). On Neon the
  // owner cannot set it, so fall back to the FK-ordered table list.
  let replica = true;
  try { await dst.query("SET LOCAL session_replication_role = replica"); }
  catch { replica = false; await dst.query("ROLLBACK"); await dst.query("BEGIN"); }
  out.replicaMode = replica;

  // 1) Identities: same UUID, origin imported, bcrypt preserved.
  const users = (await src.query(
    `SELECT u.id, u.email, u.encrypted_password, u.email_confirmed_at,
            u.created_at::text AS created_at, u.updated_at::text AS updated_at,
            u.raw_user_meta_data,
            p.name AS profile_name, p.avatar_url
     FROM auth.users u LEFT JOIN public.profiles p ON p.user_id = u.id`)).rows;
  for (const u of users) {
    const meta = u.raw_user_meta_data || {};
    const name = u.profile_name || meta.full_name || meta.name || "Student";
    await dst.query(
      `INSERT INTO auth."user" (id,name,email,email_verified,image,created_at,updated_at,origin)
       VALUES ($1,$2,$3,$4,$5,$6,$7,'imported')`,
      [u.id, name, String(u.email).trim().toLowerCase(),
       !!u.email_confirmed_at, u.avatar_url || meta.avatar_url || null,
       u.created_at, u.updated_at || u.created_at]);
    await dst.query(
      `INSERT INTO auth.account (id,account_id,provider_id,user_id,password,created_at,updated_at)
       VALUES ($1,$2,'credential',$3,$4,$5,$6)`,
      [randomUUID(), String(u.id), u.id, u.encrypted_password,
       u.created_at, u.updated_at || u.created_at]);
  }

  // 2) Public tables: column intersection, verbatim values.
  for (const t of TABLES) {
    const sCols = await cols(src, "public", t);
    const dCols = await cols(dst, "public", t);
    const dMap = new Map(dCols.map((c) => [c.column_name, c.data_type]));
    const common = sCols.filter((c) => dMap.has(c.column_name));
    const srcOnly = sCols.filter((c) => !dMap.has(c.column_name)).map((c) => c.column_name);
    const dstOnly = dCols.filter((c) => !sCols.some((s) => s.column_name === c.column_name))
      .map((c) => c.column_name);
    // Temporal columns as text: JS Date truncates microseconds.
    const expr = common.map((c) =>
      /timestamp|date|time/.test(c.data_type)
        ? `${q(c.column_name)}::text AS ${q(c.column_name)}`
        : q(c.column_name)).join(",");
    const rows = (await src.query(
      `SELECT ${expr} FROM public.${q(t)}`)).rows;
    for (const row of rows) {
      const vals = common.map((c) => {
        const v = row[c.column_name];
        if (v !== null && typeof v === "object" && !(v instanceof Date)
            && dMap.get(c.column_name) === "jsonb")
          return JSON.stringify(v);
        return v;
      });
      const conflict = t === "system_settings"
        ? ` ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value,
            updated_at=EXCLUDED.updated_at, updated_by=EXCLUDED.updated_by`
        : "";
      try {
        await dst.query(
          `INSERT INTO public.${q(t)} (${common.map((c) => q(c.column_name)).join(",")})
           VALUES (${common.map((_, i) => `$${i + 1}`).join(",")})${conflict}`, vals);
      } catch (e) { e.message = `${t}: ${e.code} ${e.column || ""}`; throw e; }
    }
    out.tables[t] = { source: rows.length, srcOnly, dstOnly };
  }
  await dst.query("COMMIT");
} catch (e) {
  await dst.query("ROLLBACK").catch(() => {});
  console.log(JSON.stringify({ ...out, error: e.message }, null, 2));
  process.exit(1);
}

// 3) Reconciliation (counts only)
let totalSrc = 0, totalDst = 0, mismatch = [];
for (const t of TABLES) {
  const d = await count(dst, `SELECT count(*) n FROM public.${q(t)}`);
  out.tables[t].target = d;
  totalSrc += out.tables[t].source; totalDst += d;
  if (d !== out.tables[t].source) mismatch.push(t);
  // PK set equality where an id column exists
  const hasId = (await cols(src, "public", t)).some((c) => c.column_name === "id");
  if (hasId) {
    const sIds = new Set((await src.query(`SELECT id::text id FROM public.${q(t)}`)).rows.map((r) => r.id));
    const dIds = new Set((await dst.query(`SELECT id::text id FROM public.${q(t)}`)).rows.map((r) => r.id));
    out.tables[t].pkEqual = sIds.size === dIds.size && [...sIds].every((x) => dIds.has(x));
    if (!out.tables[t].pkEqual) mismatch.push(`${t}:pk`);
  }
}
// Value checksum per table over common columns (hash equality only).
let checksumEqual = 0; const checksumUnequal = [];
for (const t of TABLES) {
  const sCols = await cols(src, "public", t);
  const dSet = new Set((await cols(dst, "public", t)).map((c) => c.column_name));
  const common = sCols.filter((c) => dSet.has(c.column_name))
    .map((c) => q(c.column_name)).join(",");
  const sql = `SELECT md5(COALESCE(string_agg(md5(row_to_json(x)::text),''
    ORDER BY md5(row_to_json(x)::text)),'empty')) h
    FROM (SELECT ${common} FROM public.${q(t)}) x`;
  const a = (await src.query(sql)).rows[0].h;
  const b = (await dst.query(sql)).rows[0].h;
  out.tables[t].valueChecksumEqual = a === b;
  if (a === b) checksumEqual++; else checksumUnequal.push(t);
}
check("value-checksums-35", checksumEqual === 35, { checksumEqual, checksumUnequal });
out.totals = { source: totalSrc, target: totalDst };
check("35-tables-970", TABLES.length === 35 && totalSrc === 970 && totalDst === 970, out.totals);
check("per-table-counts-pk", mismatch.length === 0, mismatch);

const dUsers = await count(dst, `SELECT count(*) n FROM auth."user"`);
const dImported = await count(dst, `SELECT count(*) n FROM auth."user" WHERE origin='imported'`);
const dVerified = await count(dst, `SELECT count(*) n FROM auth."user" WHERE email_verified`);
const dCred = await count(dst,
  `SELECT count(*) n FROM auth.account WHERE provider_id='credential' AND password LIKE '$2%'`);
const dSessions = await count(dst, `SELECT count(*) n FROM auth.session`);
check("identities-21", dUsers === 21 && dImported === 21 && dVerified === 21 && dCred === 21,
  { dUsers, dImported, dVerified, dCred });
check("sessions-not-migrated", dSessions === 0, { dSessions });

const roles = (await dst.query(
  `SELECT role::text role, count(*)::int n FROM public.user_roles GROUP BY role ORDER BY role`)).rows;
const holders = await count(dst, `SELECT count(DISTINCT user_id) n FROM public.user_roles`);
const roleLess = await count(dst,
  `SELECT count(*) n FROM auth."user" u WHERE NOT EXISTS
   (SELECT 1 FROM public.user_roles r WHERE r.user_id=u.id)`);
const profileLess = await count(dst,
  `SELECT count(*) n FROM auth."user" u WHERE NOT EXISTS
   (SELECT 1 FROM public.profiles p WHERE p.user_id=u.id)`);
out.roles = { byRole: roles, holders, roleLess, profileLess };
check("roles-20-holders-15", roles.reduce((a, r) => a + r.n, 0) === 20 && holders === 15, out.roles);
check("roleless-6-profileless-2", roleLess === 6 && profileLess === 2, { roleLess, profileLess });

// FK orphans in target (every FK constraint, count only)
const fks = (await dst.query(
  `SELECT tc.table_name, kcu.column_name, ccu.table_name AS ref_table,
          ccu.column_name AS ref_column
   FROM information_schema.table_constraints tc
   JOIN information_schema.key_column_usage kcu
     ON tc.constraint_name=kcu.constraint_name AND tc.table_schema=kcu.table_schema
   JOIN information_schema.constraint_column_usage ccu
     ON ccu.constraint_name=tc.constraint_name AND ccu.table_schema=tc.table_schema
   WHERE tc.constraint_type='FOREIGN KEY' AND tc.table_schema='public'`)).rows;
let orphans = 0; const orphanDetail = [];
for (const fk of fks) {
  const n = await count(dst,
    `SELECT count(*) n FROM public.${q(fk.table_name)} c
     WHERE c.${q(fk.column_name)} IS NOT NULL AND NOT EXISTS
     (SELECT 1 FROM public.${q(fk.ref_table)} p WHERE p.${q(fk.ref_column)}=c.${q(fk.column_name)})`);
  if (n) { orphans += n; orphanDetail.push({ table: fk.table_name, column: fk.column_name, n }); }
}
check("fk-orphans-0", orphans === 0, { fkCount: fks.length, orphans, orphanDetail });

// Role-less denied: provisioning must raise role_pending, insert nothing.
await dst.query("BEGIN");
let denied = false;
try {
  const rl = (await dst.query(
    `SELECT u.id FROM auth."user" u WHERE NOT EXISTS
     (SELECT 1 FROM public.user_roles r WHERE r.user_id=u.id)
     AND NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.user_id=u.id) LIMIT 1`)).rows[0];
  await dst.query(`SELECT set_config('app.user_id',$1,true)`, [rl.id]);
  await dst.query(`SELECT cd_private.provision_user('Rehearsal', false, NULL)`);
} catch (e) { denied = e.code === "42501"; }
await dst.query("ROLLBACK");
check("roleless-provision-denied-42501", denied, { denied });

// Storage manifest from source metadata (counts/bytes per bucket only)
try {
  const manifest = (await src.query(
    `SELECT bucket_id, count(*)::int objects,
            COALESCE(sum((metadata->>'size')::bigint),0)::bigint bytes
     FROM storage.objects GROUP BY bucket_id ORDER BY bucket_id`)).rows;
  out.storageManifest = manifest.map((m) => ({
    bucket: m.bucket_id, objects: m.objects, bytes: Number(m.bytes) }));
  const tot = manifest.reduce((a, m) => a + m.objects, 0);
  check("storage-manifest-11", tot === 11, { objects: tot });
} catch (e) { check("storage-manifest-11", false, { error: e.code }); }

out.pass = out.checks.every((c) => c.pass);
console.log(JSON.stringify(out, null, 2));
await src.end(); await dst.end();
process.exit(out.pass ? 0 : 1);
