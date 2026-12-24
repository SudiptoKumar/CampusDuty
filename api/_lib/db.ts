// Neon access via pg driver (works with the Neon pooler and plain
// local PostgreSQL; the neon-serverless websocket Pool cannot talk
// to a local cluster). Server only. The Vite client never imports this file and
// never receives DATABASE_URL. Queries are parameterized through Drizzle.
//
// Stage 1.2 role contract (G02): DATABASE_URL is the pooled connection
// for cd_runtime (LOGIN, inherits cd_app, no ownership/admin/BYPASSRLS).
// DIRECT_URL is the migration-owner direct connection, migration tooling
// only, never used by the API.
//
// Every user request runs in ONE transaction that first sets the
// transaction-local identity app.user_id from the verified JWT subject,
// so FORCE RLS policies see exactly one user and concurrent requests on
// pooled connections cannot leak identity into each other.
import { Pool } from "pg";
import { eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import {
  boolean,
  integer,
  date,
  jsonb,
  pgTable,
  text,
  time,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import {
  AccessAbort,
  decideAccess,
  dependencyMissingDecision,
  isDependencyMissing,
  isRolePendingError,
  provisionProfile,
  rolePendingDecision,
  runAccessGate,
} from "./access.js";
import type { AccessDecision } from "./access.js";

export const profiles = pgTable("profiles", {
  id: uuid("id").primaryKey(),
  userId: uuid("user_id").notNull().unique(),
  name: text("name").notNull(),
  avatarUrl: text("avatar_url"),
  email: text("email"),
  username: text("username"),
  faculty: text("faculty"),
  headline: text("headline"),
  bio: text("bio"),
  classId: text("class_id"),
  regNumber: text("reg_number"),
  bloodGroup: text("blood_group"),
  location: text("location"),
  department: text("department"),
  university: text("university"),
  phone: text("phone"),
  website: text("website"),
  skills: jsonb("skills"),
  socialLinks: jsonb("social_links"),
  gradingSystem: text("grading_system"),
  showBio: boolean("show_bio"),
  showHeadline: boolean("show_headline"),
  showFaculty: boolean("show_faculty"),
  showSemester: boolean("show_semester"),
  showClassId: boolean("show_class_id"),
  showRegNumber: boolean("show_reg_number"),
  showBloodGroup: boolean("show_blood_group"),
  showLocation: boolean("show_location"),
  showEmail: boolean("show_email"),
  showSkills: boolean("show_skills"),
  showSocialLinks: boolean("show_social_links"),
  showStats: boolean("show_stats"),
  showAchievements: boolean("show_achievements"),
  semester: integer("semester"),
  profileSetupCompleted: boolean("profile_setup_completed").notNull(),
  classAlertMinutes: integer("class_alert_minutes").notNull(),
  startOfWeek: integer("start_of_week").notNull(),
  showWeekends: boolean("show_weekends").notNull(),
  defaultClassDuration: integer("default_class_duration").notNull(),
  primaryColor: text("primary_color").notNull(),
  visitStreak: integer("visit_streak").notNull(),
  totalVisits: integer("total_visits").notNull(),
  theme: text("theme").notNull(),
  isShadowBanned: boolean("is_shadow_banned").notNull(),
  isSoftDeleted: boolean("is_soft_deleted").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
});

export const subjects = pgTable("subjects", {
  id: uuid("id").primaryKey(),
  userId: uuid("user_id").notNull(),
  name: text("name").notNull(),
  color: text("color").notNull(),
  room: text("room"),
  teacherId: uuid("teacher_id"),
  icon: text("icon"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
});

export const tasks = pgTable("tasks", {
  id: uuid("id").primaryKey(),
  userId: uuid("user_id").notNull(),
  subjectId: uuid("subject_id"),
  title: text("title").notNull(),
  dueDate: date("due_date").notNull(),
  dueTime: time("due_time"),
  type: text("type").notNull(),
  priority: text("priority").notNull(),
  isCompleted: boolean("is_completed").notNull(),
  notes: text("notes"),
  // Column exists in db (0001/0002 recurrence_rule); without this
  // mapping select() never returned it and patch set() dropped it.
  recurrenceRule: text("recurrence_rule"),
  category: text("category"),
  durationMinutes: integer("duration_minutes"),
  color: text("color"),
  remindMinutes: integer("remind_minutes"),
  subtasks: jsonb("subtasks").notNull(),
  attachments: jsonb("attachments").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
});

export function missingDbEnv(): string[] {
  return process.env.DATABASE_URL ? [] : ["DATABASE_URL"];
}

type Db = NodePgDatabase<Record<string, never>>;
export type UserTx = Parameters<Parameters<Db["transaction"]>[0]>[0];

export interface AuthedIdentity {
  id: string;
  email: string | null;
  name?: string | null;
  /**
   * Proven new signup (auth.ts identityOrigin) may receive the
   * default student role at provisioning. Absent/imported-or-unknown
   * is default-deny: no auto-student, role-less access is refused
   * with role_pending until an owner/admin grants a role (G16).
   */
  origin?: "new-signup" | "imported-or-unknown";
}

export type UserDbResult<T> =
  | { ok: true; value: T }
  | { ok: false; decision: Exclude<AccessDecision, { ok: true }> };

// Runs fn inside the identity transaction after idempotent profile
// provisioning and blocked/maintenance enforcement. Returns null when
// DATABASE_URL is not configured (honest not_configured upstream).
// Dependency-missing errors become a 503 decision, never fail-open.
export async function withUserDb<T>(
  user: AuthedIdentity,
  fn: (tx: UserTx) => Promise<T>,
): Promise<UserDbResult<T> | null> {
  const url = process.env.DATABASE_URL;
  if (!url) return null;
  const pool = new Pool({ connectionString: url });
  try {
    const db = drizzle(pool);
    return await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT set_config('app.user_id', ${user.id}, true)`);

      // Stage 1.3 ordering: external block/maintenance are read BEFORE
      // provisioning (rejected requests insert nothing); a profile-flag
      // block discovered after provisioning throws AccessAbort so this
      // transaction rolls back instead of committing the insert.
      // Dependency-missing errors propagate and roll back too; they are
      // converted to an honest 503 outside the transaction.
      const gate = await runAccessGate({
        readExternalFacts: async () => {
          const rows = await tx.execute(sql`
            SELECT cd_is_blocked(${user.id}::uuid) AS active_block,
                   cd_maintenance_mode() AS maintenance_mode`);
          const row = (rows as unknown as { rows?: Record<string, unknown>[] }).rows?.[0]
            ?? (rows as unknown as Record<string, unknown>[])[0];
          return {
            activeBlock: Boolean(row?.active_block),
            maintenanceMode: Boolean(row?.maintenance_mode),
          };
        },
        provision: async () => {
          const profile = await provisionProfile(
            {
              insertIfAbsent: async (_userId, name, email) => {
                // Canonical eligibility-gated provisioning. The
                // default-student grant is asserted ONLY for a proven
                // new signup; an imported role-less identity raises
                // role_pending inside provision_user and inserts
                // neither profile nor role. Identity comes from
                // app.user_id (verified session), never client input.
                await tx.execute(sql`
                  SELECT cd_private.provision_user(
                    ${name},
                    ${user.origin === "new-signup"},
                    ${email})`);
              },
              selectByUserId: async (userId) => {
                const rows = await tx
                  .select()
                  .from(profiles)
                  .where(eq(profiles.userId, userId))
                  .limit(1);
                return rows[0] ?? null;
              },
            },
            { id: user.id, email: user.email, name: user.name ?? undefined },
          );
          // Default deny (G16): a role-less identity - including one
          // with an existing profile - gets no app access until an
          // owner/admin role grant. A proven new signup was granted
          // student by provision_user above, so it passes here.
          // Throwing rolls back any provisioning insert in this tx.
          const roleRows = await tx.execute(sql`
            SELECT count(*)::int AS role_count
            FROM public.user_roles
            WHERE user_id = ${user.id}::uuid`);
          const roleRow = (roleRows as unknown as { rows?: Record<string, unknown>[] }).rows?.[0]
            ?? (roleRows as unknown as Record<string, unknown>[])[0];
          if (Number(roleRow?.role_count ?? 0) === 0) {
            throw new AccessAbort(rolePendingDecision());
          }
          return profile;
        },
        profileBlocked: (profile) =>
          Boolean(profile.isShadowBanned || profile.isSoftDeleted),
      });
      if (gate.ok === false) return { ok: false as const, decision: gate.decision };
      return { ok: true as const, value: await fn(tx) };
    });
  } catch (error) {
    // AccessAbort forced a rollback (rejected after provisioning);
    // dependency-missing also rolled back. Both become honest decisions.
    if (error instanceof AccessAbort) {
      return { ok: false as const, decision: error.decision };
    }
    if (isRolePendingError(error)) {
      return { ok: false as const, decision: rolePendingDecision() };
    }
    if (isDependencyMissing(error)) {
      return { ok: false as const, decision: dependencyMissingDecision() };
    }
    throw error;
  } finally {
    await pool.end().catch(() => undefined);
  }
}

export interface BootstrapProfileRow {
  id: string;
  userId: string;
  name: string;
  avatarUrl: string | null;
  email: string | null;
  username: string | null;
  faculty: string | null;
  semester: number | null;
  profileSetupCompleted: boolean;
  classAlertMinutes: number;
  visitStreak: number;
  totalVisits: number;
  theme: string;
  isShadowBanned: boolean;
  isSoftDeleted: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export type BootstrapDataResult =
  | { ok: true; profile: BootstrapProfileRow | null; roles: string[] }
  | { ok: false; decision: Exclude<AccessDecision, { ok: true }> };

const BOOTSTRAP_PROFILE_SQL = `
  SELECT id, user_id AS "userId", name, avatar_url AS "avatarUrl",
         email, username, faculty::text AS faculty, semester,
         profile_setup_completed AS "profileSetupCompleted",
         class_alert_minutes AS "classAlertMinutes",
         visit_streak AS "visitStreak", total_visits AS "totalVisits",
         theme, is_shadow_banned AS "isShadowBanned",
         is_soft_deleted AS "isSoftDeleted",
         created_at AS "createdAt", updated_at AS "updatedAt"
    FROM public.profiles WHERE user_id = $1::uuid LIMIT 1`;

/**
 * Bootstrap read (Stage 1.9A-H). Unlike withUserDb this does NOT
 * refuse a role-less identity: it returns profile (possibly null)
 * and roles (possibly empty) so the endpoint can answer
 * state="role_pending" in one call. Provisioning still happens for
 * exactly the eligible cases and no others:
 * - proven new signup: profile + default student (idempotent);
 * - identity already holding a role but no profile: profile only.
 * An imported role-less identity is never provisioned and never
 * auto-granted student here. Blocked/maintenance still fail closed
 * with a decision, before any provisioning insert.
 * Returns null when DATABASE_URL is not configured.
 */
export async function readBootstrapData(
  user: AuthedIdentity,
): Promise<BootstrapDataResult | null> {
  const url = process.env.DATABASE_URL;
  if (!url) return null;
  const pool = new Pool({ connectionString: url, max: 2 });
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT set_config('app.user_id', $1, true)", [user.id]);
    const facts = await client.query(
      `SELECT cd_is_blocked($1::uuid) AS active_block,
              cd_maintenance_mode() AS maintenance_mode`,
      [user.id],
    );
    const decision = decideAccess({
      profileBlocked: false,
      activeBlock: Boolean(facts.rows[0]?.active_block),
      maintenanceMode: Boolean(facts.rows[0]?.maintenance_mode),
    });
    if (decision.ok === false) {
      await client.query("ROLLBACK");
      return { ok: false, decision };
    }
    const readState = async (): Promise<{
      profile: BootstrapProfileRow | null;
      roles: string[];
    }> => {
      const profileRows = await client.query(BOOTSTRAP_PROFILE_SQL, [user.id]);
      const roleRows = await client.query(
        `SELECT role::text AS role FROM public.user_roles
          WHERE user_id = $1::uuid`,
        [user.id],
      );
      return {
        profile: (profileRows.rows[0] as BootstrapProfileRow | undefined) ?? null,
        roles: roleRows.rows.map((row) => String(row.role)),
      };
    };
    let state = await readState();
    const isNewSignup = user.origin === "new-signup";
    const eligible =
      isNewSignup || (state.profile === null && state.roles.length > 0);
    if (eligible && (state.profile === null || state.roles.length === 0)) {
      await client.query(
        "SELECT cd_private.provision_user($1, $2, $3)",
        [user.name?.trim() || "Student", isNewSignup, user.email],
      );
      state = await readState();
    }
    if (state.profile?.isShadowBanned || state.profile?.isSoftDeleted) {
      await client.query("ROLLBACK");
      return { ok: false, decision: { ok: false, status: 403, error: "blocked" } };
    }
    await client.query("COMMIT");
    return { ok: true, profile: state.profile, roles: state.roles };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    if (isRolePendingError(error)) {
      return { ok: false, decision: rolePendingDecision() };
    }
    if (isDependencyMissing(error)) {
      return { ok: false, decision: dependencyMissingDecision() };
    }
    throw error;
  } finally {
    client.release();
    await pool.end().catch(() => undefined);
  }
}
