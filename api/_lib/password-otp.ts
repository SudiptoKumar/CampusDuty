// Forgot password email OTP recovery.
// Codes are 6 digits, stored only as HMAC-SHA256 hashes, expire in
// 10 minutes, allow 5 verification attempts, and are single use.
// A successful reset revokes every session for the account.
import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { Pool } from "pg";
import type { PoolClient } from "pg";
import { resolveAuthDatabaseUrl } from "./auth-database-url.js";
import {
  missingEmailEnv,
  selectEmailTransport,
} from "./email-transport.js";
import type { AuthEmailTransport } from "./email-transport.js";
import { hashNewPassword } from "./passwords.js";
import { parseOrigin } from "./security.js";

export const OTP_EXPIRY_MINUTES = 10;
export const OTP_MAX_ATTEMPTS = 5;
export const OTP_REQUEST_COOLDOWN_SECONDS = 60;
export const OTP_MAX_REQUESTS_PER_HOUR = 5;

export interface OtpPool {
  query(text: string, params?: unknown[]): Promise<{ rows: any[] }>;
  connect(): Promise<PoolClient>;
}

export interface PasswordOtpDeps {
  pool: OtpPool;
  emailTransport: AuthEmailTransport;
  secret: string;
  appOrigin: string;
  now?: () => Date;
  generateCode?: () => string;
  hashPassword?: (password: string) => Promise<string>;
}

export type OtpResult =
  | { ok: true; status: 200; body: Record<string, unknown> }
  | { ok: false; status: number; body: Record<string, unknown> };

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeEmail(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const email = value.trim().toLowerCase();
  return EMAIL_RE.test(email) && email.length <= 254 ? email : null;
}

export function hashOtpCode(secret: string, userId: string, code: string): string {
  return createHmac("sha256", secret)
    .update(`password-otp\n${userId}\n${code}`)
    .digest("hex");
}

function genericRequestResult(): OtpResult {
  return {
    ok: true,
    status: 200,
    body: {
      ok: true,
      message:
        "If an account exists for that email, a recovery code has been sent.",
      expiresInMinutes: OTP_EXPIRY_MINUTES,
    },
  };
}

export async function requestPasswordOtp(
  deps: PasswordOtpDeps,
  input: { email: unknown },
): Promise<OtpResult> {
  const email = normalizeEmail(input.email);
  if (!email) {
    return { ok: false, status: 400, body: { error: "invalid_email" } };
  }
  const now = deps.now?.() ?? new Date();
  const found = await deps.pool.query(
    `SELECT id, email FROM auth."user" WHERE lower(email) = $1 LIMIT 1`,
    [email],
  );
  const user = found.rows[0] as { id: string; email: string } | undefined;
  // Do not reveal whether the account exists.
  if (!user) return genericRequestResult();

  const recent = await deps.pool.query(
    `SELECT
       count(*) FILTER (WHERE created_at > $2::timestamptz - interval '1 hour')::int AS hour_count,
       max(created_at) AS last_created_at
     FROM auth.password_otp
     WHERE user_id = $1`,
    [user.id, now.toISOString()],
  );
  const hourCount = Number(recent.rows[0]?.hour_count ?? 0);
  const last = recent.rows[0]?.last_created_at
    ? new Date(recent.rows[0].last_created_at)
    : null;
  if (
    hourCount >= OTP_MAX_REQUESTS_PER_HOUR ||
    (last &&
      now.getTime() - last.getTime() <
        OTP_REQUEST_COOLDOWN_SECONDS * 1000)
  ) {
    return {
      ok: false,
      status: 429,
      body: {
        error: "otp_rate_limited",
        message: "Please wait before requesting another code.",
      },
    };
  }

  const code =
    deps.generateCode?.() ??
    String(randomInt(0, 1_000_000)).padStart(6, "0");
  if (!/^\d{6}$/.test(code)) throw new Error("invalid generated otp");
  const codeHash = hashOtpCode(deps.secret, user.id, code);
  const expiresAt = new Date(
    now.getTime() + OTP_EXPIRY_MINUTES * 60_000,
  );

  const client = await deps.pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(
      `UPDATE auth.password_otp
          SET consumed_at = $2
        WHERE user_id = $1 AND consumed_at IS NULL`,
      [user.id, now.toISOString()],
    );
    await client.query(
      `INSERT INTO auth.password_otp
         (user_id, code_hash, expires_at, attempts, created_at)
       VALUES ($1, $2, $3, 0, $4)`,
      [user.id, codeHash, expiresAt.toISOString(), now.toISOString()],
    );
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }

  try {
    await deps.emailTransport.send({
      kind: "password-otp",
      to: user.email,
      // No code in URL or token: outbox rows must not store the code.
      url: `${deps.appOrigin}/forgot-password`,
      token: codeHash,
      userId: user.id,
      code,
    });
  } catch {
    // Invalidate the code if delivery fails, then report honestly.
    await deps.pool
      .query(
        `UPDATE auth.password_otp SET consumed_at = now()
          WHERE user_id = $1 AND code_hash = $2 AND consumed_at IS NULL`,
        [user.id, codeHash],
      )
      .catch(() => undefined);
    return {
      ok: false,
      status: 503,
      body: {
        error: "email_delivery_failed",
        message: "Recovery email could not be sent. Please try again later.",
      },
    };
  }
  return genericRequestResult();
}

export async function resetPasswordWithOtp(
  deps: PasswordOtpDeps,
  input: { email: unknown; code: unknown; newPassword: unknown },
): Promise<OtpResult> {
  const email = normalizeEmail(input.email);
  const code = typeof input.code === "string" ? input.code.trim() : "";
  const newPassword =
    typeof input.newPassword === "string" ? input.newPassword : "";
  if (!email || !/^\d{6}$/.test(code)) {
    return { ok: false, status: 400, body: { error: "invalid_otp" } };
  }
  if (newPassword.length < 8 || newPassword.length > 128) {
    return {
      ok: false,
      status: 400,
      body: {
        error: "invalid_password",
        message: "Password must be 8 to 128 characters.",
      },
    };
  }
  const now = deps.now?.() ?? new Date();
  const client = await deps.pool.connect();
  try {
    await client.query("BEGIN");
    const found = await client.query(
      `SELECT u.id AS user_id, o.id AS otp_id, o.code_hash,
              o.expires_at, o.attempts
         FROM auth."user" u
         JOIN auth.password_otp o ON o.user_id = u.id
        WHERE lower(u.email) = $1 AND o.consumed_at IS NULL
        ORDER BY o.created_at DESC
        LIMIT 1
        FOR UPDATE OF o`,
      [email],
    );
    const row = found.rows[0] as
      | {
          user_id: string;
          otp_id: string;
          code_hash: string;
          expires_at: string | Date;
          attempts: number;
        }
      | undefined;
    if (!row) {
      await client.query("ROLLBACK");
      return { ok: false, status: 400, body: { error: "invalid_otp" } };
    }
    if (new Date(row.expires_at).getTime() <= now.getTime()) {
      await client.query(
        `UPDATE auth.password_otp SET consumed_at = $2 WHERE id = $1`,
        [row.otp_id, now.toISOString()],
      );
      await client.query("COMMIT");
      return { ok: false, status: 400, body: { error: "otp_expired" } };
    }
    if (Number(row.attempts) >= OTP_MAX_ATTEMPTS) {
      await client.query("ROLLBACK");
      return { ok: false, status: 429, body: { error: "otp_attempts_exceeded" } };
    }
    const expected = Buffer.from(row.code_hash, "hex");
    const actual = Buffer.from(
      hashOtpCode(deps.secret, row.user_id, code),
      "hex",
    );
    const matches =
      expected.length === actual.length && timingSafeEqual(expected, actual);
    if (!matches) {
      const attempts = Number(row.attempts) + 1;
      await client.query(
        `UPDATE auth.password_otp
            SET attempts = $2,
                consumed_at = CASE WHEN $2 >= $3 THEN $4::timestamptz ELSE consumed_at END
          WHERE id = $1`,
        [row.otp_id, attempts, OTP_MAX_ATTEMPTS, now.toISOString()],
      );
      await client.query("COMMIT");
      return {
        ok: false,
        status: attempts >= OTP_MAX_ATTEMPTS ? 429 : 400,
        body: {
          error:
            attempts >= OTP_MAX_ATTEMPTS
              ? "otp_attempts_exceeded"
              : "invalid_otp",
          attemptsRemaining: Math.max(0, OTP_MAX_ATTEMPTS - attempts),
        },
      };
    }

    const passwordHash = await (deps.hashPassword ?? hashNewPassword)(
      newPassword,
    );
    const updated = await client.query(
      `UPDATE auth.account
          SET password = $2, updated_at = $3
        WHERE user_id = $1 AND provider_id = 'credential'`,
      [row.user_id, passwordHash, now.toISOString()],
    );
    if (updated.rowCount === 0) {
      await client.query(
        `INSERT INTO auth.account
           (account_id, provider_id, user_id, password, created_at, updated_at)
         VALUES ($1, 'credential', $1, $2, $3, $3)`,
        [row.user_id, passwordHash, now.toISOString()],
      );
    }
    await client.query(
      `UPDATE auth.password_otp
          SET consumed_at = $2, attempts = attempts + 1
        WHERE id = $1`,
      [row.otp_id, now.toISOString()],
    );
    await client.query(`DELETE FROM auth.session WHERE user_id = $1`, [
      row.user_id,
    ]);
    await client.query("COMMIT");
    return {
      ok: true,
      status: 200,
      body: {
        ok: true,
        message: "Password reset. Please sign in with your new password.",
      },
    };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

let cachedPool: Pool | null = null;

export function passwordOtpDepsFromEnv(
  env: Record<string, string | undefined> = process.env,
):
  | { ok: true; deps: PasswordOtpDeps }
  | { ok: false; missing: string[] } {
  const missing: string[] = [];
  const authDatabaseUrl = resolveAuthDatabaseUrl(env);
  if (!authDatabaseUrl) missing.push("AUTH_DATABASE_URL");
  if (!env.BETTER_AUTH_SECRET) missing.push("BETTER_AUTH_SECRET");
  const appOrigin = parseOrigin(env.APP_ORIGIN);
  if (!appOrigin) missing.push("APP_ORIGIN");
  missing.push(...missingEmailEnv(env));
  if (missing.length > 0) return { ok: false, missing: [...new Set(missing)] };
  cachedPool ??= new Pool({
    connectionString: authDatabaseUrl as string,
    max: 5,
  });
  return {
    ok: true,
    deps: {
      pool: cachedPool as unknown as OtpPool,
      emailTransport: selectEmailTransport(env, cachedPool),
      secret: env.BETTER_AUTH_SECRET as string,
      appOrigin: appOrigin as string,
    },
  };
}
