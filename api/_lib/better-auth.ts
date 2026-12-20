// Self-hosted Better Auth configuration (Stage 1.8, local synthetic).
//
// - Vercel Functions handler lives in api/auth/[...all].ts; this module
//   only builds the auth instance so tests can inject an in-memory
//   adapter, a capture email transport, and a stub access checker.
// - Production database: pg Pool on AUTH_DATABASE_URL (cd_auth role,
//   auth schema only). There is NO fallback to DATABASE_URL: the app
//   runtime role (cd_runtime) must have zero access to these tables,
//   and cd_auth must have zero access to public app tables; see
//   db/migrations/0003_better_auth.sql. Missing AUTH_DATABASE_URL is
//   an honest not_configured, never a silent role substitution.
// - Database-backed sessions in HttpOnly Secure SameSite=Lax cookies,
//   cookie cache disabled, CSRF/origin checks left ON, trusted origins
//   from APP_ORIGIN / BETTER_AUTH_URL only.
// - Legacy bcrypt passwords verify via passwords.ts and upgrade to
//   scrypt on first successful sign-in (session-create hook below).
// - Blocked/maintenance enforcement runs before a session is created
//   and again per API request in db.ts (decideAccess), fail-closed.
import { APIError, betterAuth } from "better-auth";
import type { BetterAuthOptions } from "better-auth";
import { PostgresDialect } from "kysely";
import { Pool } from "pg";
import { decideAccess, dependencyMissingDecision } from "./access.js";
import { pgSignupProvisioner } from "./provision-signup.js";
import type { SignupProvisioner } from "./provision-signup.js";
import type { AccessDecision } from "./access.js";
import {
  selectEmailTransport,
} from "./email-transport.js";
import type { AuthEmailTransport } from "./email-transport.js";
import { parseOrigin } from "./security.js";
import {
  hashNewPassword,
  isLegacyBcryptHash,
  verifyAndClassify,
  verifyPassword,
} from "./passwords.js";

export type AccessChecker = (userId: string) => Promise<AccessDecision>;

/** Per-path rate limits (window seconds / max requests), DB-backed. */
export const AUTH_RATE_LIMITS = {
  window: 60,
  max: 100,
  customRules: {
    "/sign-in/email": { window: 60, max: 10 },
    "/sign-up/email": { window: 60, max: 5 },
    "/request-password-reset": { window: 60, max: 3 },
    "/send-verification-email": { window: 60, max: 3 },
  },
} as const;

/**
 * Snake_case column mapping so the auth schema matches the rest of the
 * Neon schema (migration 0003). Table names stay Better Auth defaults
 * except rate_limit.
 */
export const AUTH_FIELD_MAP = {
  user: {
    fields: {
      emailVerified: "email_verified",
      createdAt: "created_at",
      updatedAt: "updated_at",
    },
  },
  session: {
    fields: {
      expiresAt: "expires_at",
      createdAt: "created_at",
      updatedAt: "updated_at",
      ipAddress: "ip_address",
      userAgent: "user_agent",
      userId: "user_id",
    },
  },
  account: {
    fields: {
      accountId: "account_id",
      providerId: "provider_id",
      userId: "user_id",
      accessToken: "access_token",
      refreshToken: "refresh_token",
      idToken: "id_token",
      accessTokenExpiresAt: "access_token_expires_at",
      refreshTokenExpiresAt: "refresh_token_expires_at",
      createdAt: "created_at",
      updatedAt: "updated_at",
    },
  },
  verification: {
    fields: {
      expiresAt: "expires_at",
      createdAt: "created_at",
      updatedAt: "updated_at",
    },
  },
  rateLimit: {
    modelName: "rate_limit",
    fields: { lastRequest: "last_request" },
  },
} as const;

export interface CampusAuthConfig {
  database: BetterAuthOptions["database"];
  secret: string;
  /** Public base URL of the app, e.g. https://campusduty.vercel.app */
  baseURL: string;
  /** Browser origin allowed to call auth endpoints (APP_ORIGIN). */
  appOrigin: string;
  emailTransport: AuthEmailTransport;
  /** Blocked/maintenance gate run before session creation. */
  checkAccess?: AccessChecker;
  /** Profile+student provisioning for proven new signups (hook). */
  provisionSignup?: SignupProvisioner;
  secureCookies?: boolean;
  rateLimitStorage?: "database" | "memory";
}

export function trustedOriginsFor(config: {
  baseURL: string;
  appOrigin: string;
}): string[] {
  const origins = new Set<string>();
  for (const value of [config.appOrigin, config.baseURL]) {
    try {
      origins.add(new URL(value).origin);
    } catch {
      // Invalid env values are reported by missingAuthEnv upstream;
      // never widen trust to an unparsable origin here.
    }
  }
  return [...origins];
}

/** Origin allowlist check used by the handler wrapper (defence in depth
 *  on top of Better Auth's own CSRF/origin validation). */
export function isTrustedOrigin(
  origin: string | null,
  trustedOrigins: string[],
): boolean {
  if (!origin) return false;
  try {
    return trustedOrigins.includes(new URL(origin).origin);
  } catch {
    return false;
  }
}

interface CredentialAccountLike {
  providerId: string;
  password?: string | null;
}

/**
 * Legacy upgrade step, exported for unit tests: when the credential
 * account still holds a bcrypt hash and the just-presented password
 * verifies against it, replace it with a scrypt hash. Returns true
 * when an upgrade was written. A failed upgrade leaves the bcrypt
 * marker in place so the next successful sign-in retries.
 */
export async function upgradeLegacyPassword(input: {
  accounts: CredentialAccountLike[];
  password: string;
  updatePassword: (newHash: string) => Promise<void>;
}): Promise<boolean> {
  const credential = input.accounts.find(
    (a) => a.providerId === "credential" && a.password,
  );
  if (!credential?.password || !isLegacyBcryptHash(credential.password)) {
    return false;
  }
  const check = await verifyAndClassify({
    hash: credential.password,
    password: input.password,
  });
  if (check.ok === false || !check.needsUpgrade) return false;
  await input.updatePassword(await hashNewPassword(input.password));
  return true;
}

export function createCampusAuth(config: CampusAuthConfig) {
  const secureCookies =
    config.secureCookies ?? config.baseURL.startsWith("https://");
  return betterAuth({
    appName: "Campus Duty",
    baseURL: config.baseURL,
    basePath: "/api/auth",
    secret: config.secret,
    database: config.database,
    trustedOrigins: trustedOriginsFor(config),
    telemetry: { enabled: false },
    user: {
      fields: { ...AUTH_FIELD_MAP.user.fields },
      additionalFields: {
        // Distinguishes a proven new signup from an imported identity
        // (identity-import inserts origin='imported' directly). Never
        // client-settable: input false, server default new-signup.
        origin: {
          type: "string",
          required: false,
          defaultValue: "new-signup",
          input: false,
        },
      },
    },
    session: {
      fields: { ...AUTH_FIELD_MAP.session.fields },
      expiresIn: 60 * 60 * 24 * 7,
      updateAge: 60 * 60 * 24,
      // Session-cookie cache stays disabled initially (recovery plan):
      // every session read hits the database, so logout/block revoke
      // takes effect immediately.
      cookieCache: { enabled: false },
    },
    account: {
      fields: { ...AUTH_FIELD_MAP.account.fields },
      accountLinking: { enabled: false },
    },
    verification: {
      fields: { ...AUTH_FIELD_MAP.verification.fields },
      storeIdentifier: "hashed",
    },
    rateLimit: {
      enabled: true,
      window: AUTH_RATE_LIMITS.window,
      max: AUTH_RATE_LIMITS.max,
      storage: config.rateLimitStorage ?? "database",
      modelName: AUTH_FIELD_MAP.rateLimit.modelName,
      fields: { ...AUTH_FIELD_MAP.rateLimit.fields },
      customRules: { ...AUTH_RATE_LIMITS.customRules },
    },
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: true,
      minPasswordLength: 8,
      maxPasswordLength: 128,
      autoSignIn: false,
      revokeSessionsOnPasswordReset: true,
      resetPasswordTokenExpiresIn: 60 * 60,
      password: {
        hash: hashNewPassword,
        verify: verifyPassword,
      },
      sendResetPassword: async ({ user, url, token }) => {
        await config.emailTransport.send({
          kind: "reset-password",
          to: user.email,
          url,
          token,
          userId: user.id,
        });
      },
    },
    emailVerification: {
      sendOnSignUp: true,
      sendOnSignIn: false,
      autoSignInAfterVerification: true,
      expiresIn: 60 * 60,
      sendVerificationEmail: async ({ user, url, token }) => {
        await config.emailTransport.send({
          kind: "verification",
          to: user.email,
          url,
          token,
          userId: user.id,
        });
      },
    },
    advanced: {
      useSecureCookies: secureCookies,
      disableCSRFCheck: false,
      disableOriginCheck: false,
      cookiePrefix: "campusduty",
      defaultCookieAttributes: {
        httpOnly: true,
        sameSite: "lax",
        secure: secureCookies,
        path: "/",
      },
      database: { generateId: "uuid" },
    },
    databaseHooks: {
      user: {
        create: {
          // Proven new signup only: the sign-up endpoint created this
          // row. Imported users are inserted by identity-import SQL
          // and never reach this hook, so migrated role-less users
          // stay role_pending. Provisioning is idempotent; a failure
          // is logged and retried on first API request because the
          // session user carries origin='new-signup' (auth.ts).
          after: async (user, context) => {
            if (context?.path !== "/sign-up/email") return;
            if (!config.provisionSignup) return;
            try {
              await config.provisionSignup({
                id: user.id,
                email: user.email,
                name: user.name,
              });
            } catch {
              console.error("signup provisioning failed; will retry on first API request");
            }
          },
        },
      },
      session: {
        create: {
          // Blocked/maintenance gate: no session is minted for a
          // blocked user or during maintenance. Checker failures fail
          // closed (503), matching decideAccess in the API layer.
          before: async (session) => {
            if (!config.checkAccess) return;
            let decision: AccessDecision;
            try {
              decision = await config.checkAccess(session.userId);
            } catch {
              decision = dependencyMissingDecision();
            }
            if (decision.ok === true) return;
            const denied = decision as Exclude<AccessDecision, { ok: true }>;
            if (denied.error === "blocked" || denied.error === "role_pending") {
              throw new APIError("FORBIDDEN", {
                message: denied.error,
                code: denied.error.toUpperCase(),
              });
            }
            throw new APIError("SERVICE_UNAVAILABLE", {
              message: denied.error,
              code: denied.error.toUpperCase(),
            });
          },
          // Legacy bcrypt -> scrypt upgrade on first successful
          // email sign-in. The presented password is only available
          // on this request; other session creations (verification
          // auto sign-in) have no password and skip, retrying next
          // password sign-in. Upgrade failure never blocks the login
          // that already verified; the marker stays for next time.
          after: async (session, context) => {
            try {
              if (context?.path !== "/sign-in/email") return;
              const password = (context.body as { password?: unknown } | null)
                ?.password;
              if (typeof password !== "string" || !password) return;
              const internal = context.context.internalAdapter;
              const accounts = await internal.findAccounts(session.userId);
              await upgradeLegacyPassword({
                accounts,
                password,
                updatePassword: (newHash) =>
                  internal.updatePassword(session.userId, newHash),
              });
            } catch {
              console.error("legacy password upgrade failed; will retry on next sign-in");
            }
          },
        },
      },
    },
  });
}

export type CampusAuth = ReturnType<typeof createCampusAuth>;

export class AuthNotConfiguredError extends Error {
  readonly missing: string[];
  constructor(missing: string[]) {
    super(`auth not configured, missing: ${missing.join(", ")}`);
    this.name = "AuthNotConfiguredError";
    this.missing = missing;
  }
}

/**
 * Env names required before the handler can serve (values never
 * logged). APP_ORIGIN and BETTER_AUTH_URL are BOTH required and must
 * be the exact same bare origin: cookies, verification/reset links
 * and the mutation origin guard all key off that one origin, so a
 * mismatch is a misconfiguration, not a fallback. A mismatch is
 * reported as the single name "APP_ORIGIN!=BETTER_AUTH_URL".
 */
export function missingAuthEnv(
  env: Record<string, string | undefined>,
): string[] {
  const missing: string[] = [];
  // cd_auth connection only; DATABASE_URL (cd_runtime) is not a
  // substitute and must never be used for the auth schema.
  if (!env.AUTH_DATABASE_URL) missing.push("AUTH_DATABASE_URL");
  if (!env.BETTER_AUTH_SECRET) missing.push("BETTER_AUTH_SECRET");
  const appOrigin = parseOrigin(env.APP_ORIGIN);
  const authOrigin = parseOrigin(env.BETTER_AUTH_URL);
  if (!appOrigin) missing.push("APP_ORIGIN");
  if (!authOrigin) missing.push("BETTER_AUTH_URL");
  if (appOrigin && authOrigin && appOrigin !== authOrigin) {
    missing.push("APP_ORIGIN!=BETTER_AUTH_URL");
  }
  return missing;
}

let cachedAuth: CampusAuth | null = null;
let cachedAccessPool: Pool | null = null;

/**
 * Default blocked/maintenance checker against the app database
 * (DATABASE_URL, cd_runtime): reuses the SECURITY DEFINER helpers from
 * migration 0001. Missing DATABASE_URL or unreadable dependencies
 * fail closed as dependency_missing, never allow.
 */
export function pgAccessChecker(
  env: Record<string, string | undefined> = process.env,
): AccessChecker {
  return async (userId) => {
    const url = env.DATABASE_URL;
    if (!url) return dependencyMissingDecision();
    cachedAccessPool ??= new Pool({ connectionString: url, max: 2 });
    // cd_private.is_blocked only answers for the transaction-local
    // app.user_id identity, so set it in the same transaction before
    // reading block/maintenance facts (Stage 1.9 live proof caught
    // the identity-less call always returning not-blocked).
    const client = await cachedAccessPool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT set_config('app.user_id', $1, true)", [userId]);
      const result = await client.query(
        `SELECT cd_is_blocked($1::uuid) AS active_block,
                cd_maintenance_mode() AS maintenance_mode`,
        [userId],
      );
      await client.query("COMMIT");
      const row = result.rows[0] as
        | { active_block?: unknown; maintenance_mode?: unknown }
        | undefined;
      return decideAccess({
        profileBlocked: false,
        activeBlock: Boolean(row?.active_block),
        maintenanceMode: Boolean(row?.maintenance_mode),
      });
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  };
}

/** Singleton auth instance from env (Vercel Function warm reuse). */
export function getCampusAuth(
  env: Record<string, string | undefined> = process.env,
): CampusAuth {
  if (cachedAuth) return cachedAuth;
  const missing = missingAuthEnv(env);
  if (missing.length > 0) throw new AuthNotConfiguredError(missing);
  const connectionString = env.AUTH_DATABASE_URL as string;
  const pool = new Pool({ connectionString, max: 5 });
  // missingAuthEnv above guarantees both are set and origin-equal.
  const baseURL = parseOrigin(env.BETTER_AUTH_URL) as string;
  const appOrigin = parseOrigin(env.APP_ORIGIN) as string;
  cachedAuth = createCampusAuth({
    database: {
      dialect: new PostgresDialect({ pool }),
      type: "postgres",
      schemaName: "auth",
      casing: "snake",
      transaction: true,
    },
    secret: env.BETTER_AUTH_SECRET as string,
    baseURL,
    appOrigin,
    emailTransport: selectEmailTransport(env, pool),
    checkAccess: pgAccessChecker(env),
    provisionSignup: pgSignupProvisioner(env),
    secureCookies:
      baseURL.startsWith("https://") || env.APP_ENV === "production",
  });
  return cachedAuth;
}

/** Test-only: drop the cached singleton between env scenarios. */
export function resetCampusAuthCache(): void {
  cachedAuth = null;
  cachedAccessPool = null;
}
