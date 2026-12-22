// Readiness evaluation (Stage 1.9A-H). Health fails (503) when any
// dependency the selected auth mode needs is missing or
// misconfigured: database env, Better Auth env (including
// APP_ORIGIN === BETTER_AUTH_URL), email transport config, and -
// when connection strings are present - the actual auth/app tables
// and the provisioning function. Only NAMES are reported, never
// values, connection strings or driver error text.
import { Pool } from "pg";
import { authMode } from "./auth.js";
import { resolveAuthDatabaseUrl } from "./auth-database-url.js";
import type { AuthMode } from "./auth.js";
import { missingAuthEnv } from "./better-auth.js";
import { missingEmailEnv } from "./email-transport.js";
import { firebaseProjectId } from "./firebase-auth.js";

export interface HealthReport {
  ready: boolean;
  configured: {
    database: boolean;
    supabaseAuth: boolean;
    betterAuth: boolean;
    firebaseAuth: boolean;
    emailTransport: boolean;
    authMode: AuthMode;
  };
  /** Missing/misconfigured names only, e.g. "APP_ORIGIN!=BETTER_AUTH_URL", "db:auth.rate_limit". */
  missing: string[];
}

/** Probes live databases; returns missing object names ("db:..."). */
export type DbProbe = (
  env: Record<string, string | undefined>,
) => Promise<string[]>;

const AUTH_TABLES = [
  "user",
  "session",
  "account",
  "verification",
  "rate_limit",
  "email_outbox",
] as const;
// Migration 0006 durable-outbox columns the Brevo transport writes.
const OUTBOX_COLUMNS = [
  "status",
  "attempts",
  "next_attempt_at",
  "last_error",
  "provider_message_id",
  "dedupe_key",
] as const;

async function probeOne(
  connectionString: string,
  label: string,
  run: (pool: Pool) => Promise<string[]>,
): Promise<string[]> {
  const pool = new Pool({
    connectionString,
    max: 1,
    connectionTimeoutMillis: 3_000,
    query_timeout: 3_000,
  });
  try {
    return await run(pool);
  } catch {
    return [`db:${label}_connection`];
  } finally {
    await pool.end().catch(() => undefined);
  }
}

/**
 * Live object probe. App DB: profiles, user_roles and
 * cd_private.provision_user. Auth DB: every auth table plus the
 * 0006 outbox columns, using AUTH_DATABASE_URL when set and
 * DATABASE_URL as fallback. Absence is reported by env name in
 * evaluateHealth instead.
 */
export const probeDatabases: DbProbe = async (env) => {
  const missing: string[] = [];
  if (env.DATABASE_URL) {
    missing.push(
      ...(await probeOne(env.DATABASE_URL, "database", async (pool) => {
        const result = await pool.query(
          `SELECT to_regclass('public.profiles') AS profiles,
                  to_regclass('public.user_roles') AS user_roles,
                  EXISTS (
                    SELECT 1 FROM pg_proc p
                      JOIN pg_namespace n ON n.oid = p.pronamespace
                     WHERE n.nspname = 'cd_private'
                       AND p.proname = 'provision_user'
                  ) AS provision_user,
                  to_regclass('public.firebase_identities') AS firebase_identities,
                  EXISTS (
                    SELECT 1 FROM pg_proc p
                      JOIN pg_namespace n ON n.oid = p.pronamespace
                     WHERE n.nspname = 'cd_private'
                       AND p.proname = 'resolve_firebase_user'
                  ) AS resolve_firebase_user`,
        );
        const row = result.rows[0] ?? {};
        const absent: string[] = [];
        if (!row.profiles) absent.push("db:public.profiles");
        if (!row.user_roles) absent.push("db:public.user_roles");
        if (!row.provision_user) absent.push("db:cd_private.provision_user");
        if (!row.firebase_identities) absent.push("db:public.firebase_identities");
        if (!row.resolve_firebase_user) absent.push("db:cd_private.resolve_firebase_user");
        return absent;
      })),
    );
  }
  const authDatabaseUrl = resolveAuthDatabaseUrl(env);
  if (authDatabaseUrl) {
    missing.push(
      ...(await probeOne(authDatabaseUrl, "auth_database", async (pool) => {
        const tables = await pool.query(
          `SELECT table_name FROM information_schema.tables
            WHERE table_schema = 'auth'`,
        );
        const present = new Set(tables.rows.map((row) => String(row.table_name)));
        const absent = AUTH_TABLES.filter((table) => !present.has(table)).map(
          (table) => `db:auth.${table}`,
        );
        if (present.has("email_outbox")) {
          const columns = await pool.query(
            `SELECT column_name FROM information_schema.columns
              WHERE table_schema = 'auth' AND table_name = 'email_outbox'`,
          );
          const presentColumns = new Set(
            columns.rows.map((row) => String(row.column_name)),
          );
          for (const column of OUTBOX_COLUMNS) {
            if (!presentColumns.has(column)) {
              absent.push(`db:auth.email_outbox.${column}`);
            }
          }
        }
        return absent;
      })),
    );
  }
  return missing;
};

export async function evaluateHealth(
  env: Record<string, string | undefined> = process.env,
  probe: DbProbe = probeDatabases,
): Promise<HealthReport> {
  const mode = authMode(env);
  const authMissing = missingAuthEnv(env);
  const emailMissing = missingEmailEnv(env);
  const configured = {
    database: Boolean(env.DATABASE_URL),
    supabaseAuth: Boolean(
      env.SUPABASE_URL &&
        (env.SUPABASE_PUBLISHABLE_KEY ?? env.SUPABASE_ANON_KEY),
    ),
    betterAuth: authMissing.length === 0,
    firebaseAuth: Boolean(firebaseProjectId(env)),
    emailTransport: emailMissing.length === 0,
    authMode: mode,
  };

  const missing: string[] = [];
  if (!configured.database) missing.push("DATABASE_URL");
  // Legacy Supabase mode sends its own auth email; every other mode
  // needs the full Better Auth + transport stack. Dual mode is ready
  // when either leg is complete, but reports the Better Auth leg's
  // gaps only when neither leg works.
  const betterAuthLeg = [...authMissing, ...emailMissing];
  if (mode === "legacy") {
    if (!env.SUPABASE_URL) missing.push("SUPABASE_URL");
    if (!(env.SUPABASE_PUBLISHABLE_KEY ?? env.SUPABASE_ANON_KEY)) {
      missing.push("SUPABASE_PUBLISHABLE_KEY");
    }
  } else if (mode === "firebase" || configured.firebaseAuth) {
    // Firebase sends verification/reset mail itself; no Brevo or
    // Better Auth env is required for sign-in.
    if (!configured.firebaseAuth) missing.push("FIREBASE_PROJECT_ID");
  } else if (mode === "dual") {
    if (betterAuthLeg.length > 0 && !configured.supabaseAuth) {
      missing.push(...betterAuthLeg);
    }
  } else {
    missing.push(...betterAuthLeg);
  }

  if (env.DATABASE_URL || env.AUTH_DATABASE_URL) {
    missing.push(...(await probe(env)));
  }

  return { ready: missing.length === 0, configured, missing };
}
