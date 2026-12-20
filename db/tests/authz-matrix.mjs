// Stage 1.7 authorization matrix: 8 actors x 4 ops x 35 tables =
// 1,120 classified decisions. Classification mirrors
// db/migrations/0002_canonical.sql policies + grants exactly.
// Scenario: SELECT/UPDATE/DELETE act on the synthetic fixture row
// (db/tests/fixtures-synthetic.sql; owner noted per table below).
// INSERT = inserting a new row owned by the actor (exceptions:
// study_room_members adds a member to A's room, user_roles grants a
// role, user_blocks creates a block, system_settings creates a key).
// blocked / soft_deleted = student A in that state, so the
// own-profile-read exception is visible. decision: allow | deny |
// conditional (allow only under the named scope, e.g. via a
// cd_private function or a matching faculty/semester/active row).
// Run: node db/tests/authz-matrix.mjs [--stdout]
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

export const ACTORS = [
  "anonymous", "student_a", "student_b", "cr",
  "admin", "super_admin", "blocked", "soft_deleted",
];
export const OPS = ["select", "insert", "update", "delete"];
export const TABLES = [
  "achievements", "admin_audit_logs", "app_notifications", "attendance",
  "campus_events", "class_teachers", "classes", "classroom_posts",
  "direct_messages", "expenses", "goals", "grades", "import_history",
  "marketplace_listings", "notes", "poll_votes", "polls",
  "post_bookmarks", "post_comments", "post_reactions", "profiles",
  "shared_links", "study_room_members", "study_rooms",
  "subject_teachers", "subjects", "system_settings", "tasks",
  "teachers", "terms", "tutor_profiles", "user_activity_notifications",
  "user_blocks", "user_notification_reads", "user_roles",
];
// Fixture-row owner/party per table (see fixtures-synthetic.sql).
export const FIXTURE_ROW = {
  profiles: "A", user_roles: "A", user_blocks: "about BLOCKED, by ADMIN",
  teachers: "A", terms: "A", subjects: "A", classes: "A", tasks: "A",
  attendance: "A", grades: "A", class_teachers: "A",
  subject_teachers: "A", achievements: "A", expenses: "A", goals: "A",
  notes: "A", classroom_posts: "A, published, everyone, FBA sem 3",
  post_comments: "B on A's post", post_reactions: "B on A's post",
  post_bookmarks: "B bookmarking A's post", polls: "B",
  poll_votes: "A voted on B's poll", direct_messages: "A -> B",
  campus_events: "CR, global", app_notifications: "ADMIN, active",
  user_notification_reads: "A", user_activity_notifications: "recipient A",
  marketplace_listings: "A, active", tutor_profiles: "A, active",
  study_rooms: "A", study_room_members: "B in A's room",
  shared_links: "A, unexpired", import_history: "B imported A's link",
  admin_audit_logs: "ADMIN", system_settings: "maintenance_mode",
};

const AUTHED = ["student_a", "student_b", "cr", "admin", "super_admin"];
const MODS = ["cr", "admin", "super_admin"];
const ADMINS = ["admin", "super_admin"];
const allow = (scope) => ({ decision: "allow", scope });
const deny = (scope = "default-deny") => ({ decision: "deny", scope });
const cond = (scope) => ({ decision: "conditional", scope });

// Owner-only CRUD; insert = own new row for any authenticated actor.
const ownerCrud = (owner, insertScope = "own row") => ({
  select: (a) => (a === owner ? allow("owner") : deny()),
  insert: (a) => (AUTHED.includes(a)
    ? (insertScope === "own row" ? allow(insertScope) : cond(insertScope))
    : deny(a === "anonymous" ? "no identity" : "blocked/deleted")),
  update: (a) => (a === owner ? allow("owner") : deny()),
  delete: (a) => (a === owner ? allow("owner") : deny()),
});
const noWrite = {
  update: () => deny("no grant/policy (append-only)"),
  delete: () => deny("no grant/policy (append-only)"),
};

const SPEC = {
  expenses: ownerCrud("student_a"), goals: ownerCrud("student_a"),
  notes: ownerCrud("student_a"), teachers: ownerCrud("student_a"),
  terms: ownerCrud("student_a"), study_rooms: ownerCrud("student_a"),
  subjects: ownerCrud("student_a", "own row + own teacher or none"),
  tasks: ownerCrud("student_a", "own row + own subject or none"),
  classes: ownerCrud("student_a", "own row + own subject"),
  grades: ownerCrud("student_a", "own row + own subject and term"),
  attendance: ownerCrud("student_a", "own row + own subject/class"),
  class_teachers: ownerCrud("student_a", "own row + own class and teacher"),
  subject_teachers: ownerCrud("student_a", "own row + own subject and teacher"),
  achievements: { ...ownerCrud("student_a"), ...noWrite },
  import_history: {
    select: (a) => (a === "student_b" ? allow("owner") : deny()),
    insert: (a) => (AUTHED.includes(a) ? cond("own row + existing shared link") : deny()),
    ...noWrite,
  },
  post_bookmarks: {
    select: (a) => (a === "student_b" ? allow("owner") : deny()),
    insert: (a) => (AUTHED.includes(a) ? cond("own row + can view post") : deny()),
    update: () => deny("no grant/policy"),
    delete: (a) => (a === "student_b" ? allow("owner") : deny()),
  },
  profiles: {
    select: (a) => {
      if (["student_a", "blocked", "soft_deleted"].includes(a)) return allow("own profile (even blocked/deleted)");
      if (ADMINS.includes(a)) return allow("admin read");
      if (AUTHED.includes(a)) return cond("public projection function, show_* enforced");
      return deny("no identity");
    },
    insert: (a) => (AUTHED.includes(a) ? allow("own profile") : deny()),
    update: (a) => (a === "student_a" ? allow("owner, protected columns excluded") : deny()),
    delete: (a) => (a === "student_a" ? allow("owner") : deny()),
  },
  tutor_profiles: {
    select: (a) => {
      if (a === "student_a") return allow("owner");
      if (AUTHED.includes(a)) return cond("active row (direct; published fields via function)");
      return deny();
    },
    insert: (a) => (AUTHED.includes(a) ? allow("own row") : deny()),
    update: (a) => (a === "student_a" ? allow("owner") : deny()),
    delete: (a) => (a === "student_a" ? allow("owner") : deny()),
  },
  study_room_members: {
    select: (a) => (["student_a", "student_b"].includes(a) ? allow("room owner or member") : deny()),
    insert: (a) => (a === "student_a" ? allow("room owner adds member") : deny("members by owner only")),
    update: (a) => (a === "student_a" ? allow("room owner") : deny()),
    delete: (a) => (["student_a", "student_b"].includes(a) ? allow("room owner or leave") : deny()),
  },
  classroom_posts: {
    select: (a) => {
      if (a === "student_a" || MODS.includes(a)) return allow("author/moderator");
      if (a === "student_b") return cond("published + everyone + faculty/semester match");
      return deny();
    },
    insert: (a) => (AUTHED.includes(a) ? allow("own post") : deny()),
    update: (a) => (a === "student_a" || MODS.includes(a) ? allow("author/moderator") : deny()),
    delete: (a) => (a === "student_a" || MODS.includes(a) ? allow("author/moderator") : deny()),
  },
  post_comments: {
    select: (a) => (MODS.includes(a) ? allow("moderator, any post")
      : AUTHED.includes(a) ? cond("can view post") : deny()),
    insert: (a) => (AUTHED.includes(a) ? cond("own comment + can view post") : deny()),
    update: (a) => (a === "student_b" || MODS.includes(a) ? allow("author/moderator") : deny()),
    delete: (a) => (a === "student_b" || MODS.includes(a) ? allow("author/moderator") : deny()),
  },
  post_reactions: {
    select: (a) => (MODS.includes(a) ? allow("moderator, any post")
      : AUTHED.includes(a) ? cond("can view post") : deny()),
    insert: (a) => (AUTHED.includes(a) ? cond("own reaction + can view post") : deny()),
    update: () => deny("no grant/policy"),
    delete: (a) => (a === "student_b" ? allow("owner") : deny()),
  },
  polls: {
    select: (a) => (AUTHED.includes(a) ? allow("authenticated") : deny()),
    insert: (a) => (AUTHED.includes(a) ? allow("own poll") : deny()),
    update: (a) => (a === "student_b" ? allow("owner") : deny()),
    delete: (a) => (a === "student_b" || MODS.includes(a) ? allow("owner/moderator") : deny()),
  },
  poll_votes: {
    select: (a) => {
      if (["student_a", "student_b"].includes(a)) return allow("voter or poll owner");
      if (AUTHED.includes(a)) return cond("aggregates only via poll_vote_counts()");
      return deny();
    },
    insert: (a) => (AUTHED.includes(a) ? cond("own vote + existing poll") : deny()),
    ...noWrite,
  },
  direct_messages: {
    select: (a) => (["student_a", "student_b"].includes(a) ? allow("sender/receiver only") : deny("no admin read")),
    insert: (a) => (AUTHED.includes(a) ? allow("as sender") : deny()),
    update: (a) => (a === "student_b" ? allow("receiver, is_read column only") : deny()),
    delete: (a) => (["student_a", "student_b"].includes(a) ? allow("sender/receiver") : deny()),
  },
  campus_events: {
    select: (a) => (MODS.includes(a) ? allow("cr/admin, any event")
      : AUTHED.includes(a) ? cond("global or faculty match") : deny()),
    insert: (a) => (MODS.includes(a) ? allow("cr/admin write") : deny()),
    update: (a) => (MODS.includes(a) ? allow("creator cr or admin") : deny()),
    delete: (a) => (MODS.includes(a) ? allow("creator cr or admin") : deny()),
  },
  app_notifications: {
    select: (a) => (MODS.includes(a) ? allow("cr/admin, incl. inactive")
      : AUTHED.includes(a) ? cond("active only") : deny()),
    insert: (a) => (MODS.includes(a) ? allow("cr/admin write") : deny()),
    update: (a) => (MODS.includes(a) ? allow("cr/admin write") : deny()),
    delete: (a) => (MODS.includes(a) ? allow("cr/admin write") : deny()),
  },
  marketplace_listings: {
    select: (a) => {
      if (a === "student_a") return allow("seller");
      if (AUTHED.includes(a)) return cond("active listings only");
      return deny();
    },
    insert: (a) => (AUTHED.includes(a) ? allow("own listing") : deny()),
    update: (a) => (a === "student_a" ? allow("seller") : deny()),
    delete: (a) => (a === "student_a" ? allow("seller") : deny()),
  },
  shared_links: {
    select: (a) => {
      if (a === "student_a") return allow("owner");
      if (["blocked", "soft_deleted"].includes(a)) return deny("blocked/deleted");
      return cond("valid unexpired token/code via function, payload only");
    },
    insert: (a) => (AUTHED.includes(a) ? allow("own link") : deny()),
    update: (a) => (a === "student_a" ? allow("owner") : deny()),
    delete: (a) => (a === "student_a" ? allow("owner") : deny()),
  },
  user_activity_notifications: {
    select: (a) => (a === "student_a" ? allow("recipient only") : deny()),
    insert: (a) => (AUTHED.includes(a)
      ? cond("no direct insert; create_activity_notification() as actor")
      : deny()),
    update: (a) => (a === "student_a" ? allow("recipient, is_read column only") : deny()),
    delete: () => deny("no grant/policy"),
  },
  user_notification_reads: {
    select: (a) => (a === "student_a" ? allow("recipient only") : deny()),
    insert: (a) => (AUTHED.includes(a) ? cond("own read mark + visible notification") : deny()),
    update: (a) => (a === "student_a" ? allow("owner") : deny()),
    delete: () => deny("no grant/policy"),
  },
  user_roles: {
    select: (a) => (a === "student_a" || ADMINS.includes(a) ? allow("own role or admin") : deny("no student access to others")),
    insert: (a) => (a === "super_admin" ? allow("admin API, incl. super_admin grant")
      : a === "admin" ? cond("admin API; super_admin grant needs super_admin")
      : deny("provisioning via function only")),
    update: (a) => (a === "super_admin" ? allow("admin API, incl. super_admin change")
      : a === "admin" ? cond("admin API; super_admin change needs super_admin") : deny()),
    delete: (a) => (a === "super_admin" ? allow("admin API, incl. super_admin removal")
      : a === "admin" ? cond("admin API; super_admin removal needs super_admin") : deny()),
  },
  user_blocks: {
    select: (a) => (ADMINS.includes(a) ? allow("admin only") : deny("no direct student access")),
    insert: (a) => (ADMINS.includes(a) ? allow("admin, blocked_by = self") : deny()),
    update: (a) => (ADMINS.includes(a) ? allow("admin; unblock = is_active false") : deny()),
    delete: () => deny("history preserved, no delete"),
  },
  admin_audit_logs: {
    select: (a) => (ADMINS.includes(a) ? allow("admin only") : deny()),
    insert: (a) => (ADMINS.includes(a) ? allow("append own action") : deny()),
    ...noWrite,
  },
  system_settings: {
    select: (a) => {
      if (ADMINS.includes(a)) return allow("admin only");
      if (["blocked", "soft_deleted"].includes(a)) return deny("blocked/deleted");
      return cond("maintenance boolean only via maintenance_mode()");
    },
    insert: (a) => (a === "super_admin" ? allow("super_admin only") : deny()),
    update: (a) => (ADMINS.includes(a) ? cond("admin, updated_by = self") : deny()),
    delete: () => deny("no grant/policy"),
  },
};

export function classify(actor, table, op) {
  if (!ACTORS.includes(actor)) throw new Error(`unknown actor ${actor}`);
  if (!TABLES.includes(table)) throw new Error(`unknown table ${table}`);
  if (!OPS.includes(op)) throw new Error(`unknown op ${op}`);
  const { decision, scope } = SPEC[table][op](actor);
  return { actor, table, op, decision, scope };
}

export function buildMatrix() {
  const decisions = [];
  for (const table of TABLES)
    for (const actor of ACTORS)
      for (const op of OPS) decisions.push(classify(actor, table, op));
  const counts = { allow: 0, deny: 0, conditional: 0 };
  for (const d of decisions) counts[d.decision] += 1;
  return {
    stage: "1.7",
    scenario: "select/update/delete on synthetic fixture row; insert = new row owned by actor (see authz-matrix.mjs header)",
    actors: ACTORS, ops: OPS, tables: TABLES, fixtureRow: FIXTURE_ROW,
    total: decisions.length, counts, decisions,
  };
}

const isMain = process.argv[1]
  && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const matrix = buildMatrix();
  if (process.argv.includes("--stdout")) {
    console.log(JSON.stringify(matrix, null, 2));
  } else {
    const out = path.join(path.dirname(fileURLToPath(import.meta.url)), "authz-matrix.json");
    writeFileSync(out, JSON.stringify(matrix, null, 2) + "\n");
    console.log(`authz matrix: ${matrix.total} decisions `
      + `(allow ${matrix.counts.allow}, conditional ${matrix.counts.conditional}, `
      + `deny ${matrix.counts.deny}) -> ${out}`);
  }
}
