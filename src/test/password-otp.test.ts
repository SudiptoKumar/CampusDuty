import { describe, expect, it } from "vitest";
import { InMemoryEmailOutbox, renderAuthEmail } from "../../api/_lib/email-transport";
import {
  hashOtpCode,
  passwordOtpDepsFromEnv,
  requestPasswordOtp,
  resetPasswordWithOtp,
} from "../../api/_lib/password-otp";
import type { OtpPool } from "../../api/_lib/password-otp";
import { createPasswordOtpHandler } from "../../api/_lib/password-otp-handler";

class FakePool implements OtpPool {
  user = { id: "user-1", email: "student@example.com" };
  otp: any = null;
  passwordHash = "old";
  sessionsDeleted = false;
  queries: string[] = [];

  async connect() {
    return {
      query: (text: string, params?: unknown[]) => this.query(text, params),
      release: () => undefined,
    } as any;
  }

  async query(text: string, params: unknown[] = []) {
    this.queries.push(text);
    if (text.includes('FROM auth."user" WHERE lower(email)')) {
      return { rows: params[0] === this.user.email ? [this.user] : [] };
    }
    if (text.includes("hour_count")) {
      return {
        rows: [
          {
            hour_count: this.otp ? 1 : 0,
            last_created_at: this.otp?.created_at ?? null,
          },
        ],
      };
    }
    if (text.startsWith("UPDATE auth.password_otp\n          SET consumed_at = $2\n        WHERE user_id")) {
      if (this.otp) this.otp.consumed_at = params[1];
      return { rows: [], rowCount: 1 };
    }
    if (text.includes("INSERT INTO auth.password_otp")) {
      this.otp = {
        id: "otp-1",
        user_id: params[0],
        code_hash: params[1],
        expires_at: params[2],
        attempts: 0,
        created_at: params[3],
        consumed_at: null,
      };
      return { rows: [], rowCount: 1 };
    }
    if (text.includes("JOIN auth.password_otp")) {
      if (!this.otp || this.otp.consumed_at) return { rows: [] };
      return {
        rows: [
          {
            user_id: this.user.id,
            otp_id: this.otp.id,
            code_hash: this.otp.code_hash,
            expires_at: this.otp.expires_at,
            attempts: this.otp.attempts,
          },
        ],
      };
    }
    if (text.includes("SET attempts = $2")) {
      this.otp.attempts = params[1];
      if (Number(params[1]) >= Number(params[2])) {
        this.otp.consumed_at = params[3];
      }
      return { rows: [], rowCount: 1 };
    }
    if (text.includes("UPDATE auth.account")) {
      this.passwordHash = String(params[1]);
      return { rows: [], rowCount: 1 };
    }
    if (text.includes("SET consumed_at = $2, attempts")) {
      this.otp.consumed_at = params[1];
      this.otp.attempts += 1;
      return { rows: [], rowCount: 1 };
    }
    if (text.includes("DELETE FROM auth.session")) {
      this.sessionsDeleted = true;
      return { rows: [], rowCount: 2 };
    }
    if (text.includes("SET consumed_at = $2 WHERE id")) {
      this.otp.consumed_at = params[1];
      return { rows: [], rowCount: 1 };
    }
    return { rows: [], rowCount: 0 };
  }
}

function deps(pool: FakePool, outbox = new InMemoryEmailOutbox()) {
  return {
    pool,
    emailTransport: outbox,
    secret: "test-secret",
    appOrigin: "https://campusduty.vercel.app",
    generateCode: () => "123456",
    hashPassword: async (password: string) => `hashed:${password}`,
  };
}

describe("password OTP recovery", () => {
  it("requests a hashed 6 digit code and emails it without storing code in token", async () => {
    const pool = new FakePool();
    const outbox = new InMemoryEmailOutbox();
    const result = await requestPasswordOtp(deps(pool, outbox), {
      email: "Student@Example.com",
    });
    expect(result.status).toBe(200);
    expect(pool.otp.code_hash).toBe(
      hashOtpCode("test-secret", "user-1", "123456"),
    );
    expect(pool.otp.code_hash).not.toContain("123456");
    expect(outbox.messages[0].code).toBe("123456");
    expect(outbox.messages[0].token).not.toBe("123456");
    expect(outbox.messages[0].url).not.toContain("123456");
    const rendered = renderAuthEmail(outbox.messages[0]);
    expect(rendered.textContent).toContain("123456");
    expect(rendered.textContent).toContain("10 minutes");
  });

  it("does not reveal unknown accounts", async () => {
    const pool = new FakePool();
    const outbox = new InMemoryEmailOutbox();
    const result = await requestPasswordOtp(deps(pool, outbox), {
      email: "nobody@example.com",
    });
    expect(result.status).toBe(200);
    expect(outbox.messages).toHaveLength(0);
  });

  it("limits wrong attempts and resets with session revoke", async () => {
    const pool = new FakePool();
    const outbox = new InMemoryEmailOutbox();
    await requestPasswordOtp(deps(pool, outbox), {
      email: "student@example.com",
    });
    const wrong = await resetPasswordWithOtp(deps(pool, outbox), {
      email: "student@example.com",
      code: "000000",
      newPassword: "new-password",
    });
    expect(wrong.status).toBe(400);
    expect(pool.otp.attempts).toBe(1);
    const ok = await resetPasswordWithOtp(deps(pool, outbox), {
      email: "student@example.com",
      code: "123456",
      newPassword: "new-password",
    });
    expect(ok.status).toBe(200);
    expect(pool.passwordHash).toBe("hashed:new-password");
    expect(pool.sessionsDeleted).toBe(true);
    expect(pool.otp.consumed_at).toBeTruthy();
  });

  it("rejects expired codes", async () => {
    const pool = new FakePool();
    const outbox = new InMemoryEmailOutbox();
    await requestPasswordOtp(deps(pool, outbox), {
      email: "student@example.com",
    });
    pool.otp.expires_at = new Date(Date.now() - 1000).toISOString();
    const result = await resetPasswordWithOtp(deps(pool, outbox), {
      email: "student@example.com",
      code: "123456",
      newPassword: "new-password",
    });
    expect(result.status).toBe(400);
    expect(result.body.error).toBe("otp_expired");
  });

  it("uses DATABASE_URL when AUTH_DATABASE_URL is absent", () => {
    const result = passwordOtpDepsFromEnv({
      APP_ENV: "test",
      DATABASE_URL: "postgres://app@example.test/db",
      BETTER_AUTH_SECRET: "secret",
      APP_ORIGIN: "https://campusduty.vercel.app",
    });
    expect(result.ok).toBe(true);
  });

  it("dispatches by action and rejects unknown actions", async () => {
    const saved = { ...process.env };
    process.env.APP_ENV = "production";
    delete process.env.AUTH_EMAIL_TRANSPORT;
    delete process.env.BREVO_API_KEY;
    const handler = createPasswordOtpHandler();
    const run = async (body: Record<string, unknown>) => {
      let status = 0;
      let payload: any = null;
      const res = {
        status(code: number) { status = code; return this; },
        json(body: unknown) { payload = body; },
        setHeader() {},
      };
      await handler({ method: "POST", headers: {}, body } as any, res as any);
      return { status, payload };
    };
    expect(await run({ action: "nope", email: "student@example.com" }))
      .toEqual({ status: 400, payload: { error: "invalid_action" } });
    const request = await run({ action: "request", email: "student@example.com" });
    expect([200, 400, 429, 500, 503]).toContain(request.status);
    expect(request.payload.error).not.toBe("invalid_action");
    const reset = await run({ action: "reset", email: "student@example.com", code: "123456", newPassword: "new-password" });
    expect([200, 400, 429, 500, 503]).toContain(reset.status);
    expect(reset.payload.error).not.toBe("invalid_action");
    process.env = saved;
  });

  it("reports Brevo env missing honestly", () => {
    const result = passwordOtpDepsFromEnv({
      APP_ENV: "production",
      AUTH_DATABASE_URL: "postgres://example",
      BETTER_AUTH_SECRET: "secret",
      APP_ORIGIN: "https://campusduty.vercel.app",
    });
    expect(result.ok).toBe(false);
    if (result.ok === false) {
      expect(result.missing).toContain("AUTH_EMAIL_TRANSPORT");
    }
  });
});
