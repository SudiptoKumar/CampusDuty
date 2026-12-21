// Auth email transport (Stage 1.9A-H). Env-only selection:
//
// - AUTH_EMAIL_TRANSPORT=capture: local/preview capture into
//   auth.email_outbox (or memory in tests). Never in production.
// - AUTH_EMAIL_TRANSPORT=brevo: durable enqueue into
//   auth.email_outbox FIRST (migration 0006 columns), then one send
//   attempt via the Brevo transactional API. The row records status,
//   attempts, next_attempt_at, last_error and provider_message_id, so
//   a failed attempt stays visible/retryable instead of vanishing.
// - Unset: capture only in local/development/test/preview; production
//   (and any unknown value) fails closed.
//
// Brevo config is env-only: BREVO_API_KEY, AUTH_EMAIL_FROM,
// AUTH_EMAIL_FROM_NAME, optional AUTH_EMAIL_REPLY_TO. In preview,
// AUTH_EMAIL_ALLOWLIST (comma-separated exact addresses and/or
// domains, "@example.com" or "example.com") gates recipients: anyone
// not allowlisted is enqueued as 'suppressed' and never sent, so a
// preview deployment cannot mail real users.
//
// Tracking: Brevo's transactional API has no per-message
// open/click-tracking switch, so this code sends no tags, no params
// and no tracking fields, and the templates carry no images or extra
// links. Disabling/anonymizing transactional tracking is an
// account-level Brevo setting the owner must set in Brevo itself;
// code cannot guarantee it.
import { createHash } from "node:crypto";

export interface AuthEmailMessage {
  kind: "verification" | "reset-password" | "password-otp";
  to: string;
  /** Full action URL containing the single-use token. */
  url: string;
  token: string;
  userId: string;
  /** One-time code for password-otp. Never stored in outbox token/url. */
  code?: string;
}

export interface AuthEmailTransport {
  send(message: AuthEmailMessage): Promise<void>;
}

/** Test/dev capture. Messages stay in process memory only. */
export class InMemoryEmailOutbox implements AuthEmailTransport {
  readonly messages: AuthEmailMessage[] = [];

  async send(message: AuthEmailMessage): Promise<void> {
    this.messages.push({ ...message });
  }

  latest(kind: AuthEmailMessage["kind"], to?: string): AuthEmailMessage | null {
    for (let i = this.messages.length - 1; i >= 0; i--) {
      const m = this.messages[i];
      if (m.kind === kind && (to === undefined || m.to === to)) return m;
    }
    return null;
  }
}

export interface OutboxPool {
  query(text: string, params?: unknown[]): Promise<unknown>;
}

function rowsOf(result: unknown): Record<string, unknown>[] {
  const rows = (result as { rows?: unknown } | null)?.rows;
  return Array.isArray(rows) ? (rows as Record<string, unknown>[]) : [];
}

/**
 * Capture into auth.email_outbox, populating dedupe_key (migration
 * 0006) so a retried capture of the same logical message reuses one
 * row instead of duplicating a live-token row. Before 0006 is
 * applied the column does not exist (42703); fall back to the
 * 0003-column insert so capture still works on an unmigrated
 * preview. The row contains a live single-use token: local/preview
 * synthetic use only, purge after use, never enable capture against
 * real accounts.
 */
export class PgEmailOutbox implements AuthEmailTransport {
  constructor(private readonly pool: OutboxPool) {}

  async send(message: AuthEmailMessage): Promise<void> {
    const params = [
      message.kind,
      message.to,
      message.url,
      message.token,
      message.userId,
    ];
    try {
      await this.pool.query(
        `INSERT INTO auth.email_outbox
           (kind, to_email, url, token, user_id, status, dedupe_key)
         VALUES ($1, $2, $3, $4, $5, 'captured', $6)
         ON CONFLICT (dedupe_key) DO NOTHING`,
        [...params, dedupeKeyFor(message)],
      );
    } catch (error) {
      if ((error as { code?: unknown } | null)?.code !== "42703") throw error;
      await this.pool.query(
        `INSERT INTO auth.email_outbox (kind, to_email, url, token, user_id, status)
         VALUES ($1, $2, $3, $4, $5, 'captured')`,
        params,
      );
    }
  }
}

export class NotConfiguredEmailTransport implements AuthEmailTransport {
  constructor(private readonly missing: string[] = []) {}

  async send(): Promise<void> {
    throw new Error(
      "auth email transport not configured" +
        (this.missing.length > 0 ? `, missing: ${this.missing.join(", ")}` : "") +
        ": set AUTH_EMAIL_TRANSPORT=capture for local/preview, or " +
        "AUTH_EMAIL_TRANSPORT=brevo with BREVO_API_KEY, AUTH_EMAIL_FROM " +
        "and AUTH_EMAIL_FROM_NAME for production",
    );
  }
}

const CAPTURE_ENVS = new Set(["local", "development", "test", "preview"]);
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function appEnv(env: Record<string, string | undefined>): string {
  return (env.APP_ENV ?? "").trim().toLowerCase();
}

/**
 * Env NAMES that are missing/invalid for the selected transport
 * (values never returned). Empty means the transport is configured.
 * Preview + Brevo additionally requires a non-empty allowlist, so a
 * preview deployment is never "ready" to mail arbitrary recipients.
 */
export function missingEmailEnv(
  env: Record<string, string | undefined>,
): string[] {
  const requested = env.AUTH_EMAIL_TRANSPORT?.trim().toLowerCase();
  if (requested === undefined || requested === "") {
    return CAPTURE_ENVS.has(appEnv(env)) ? [] : ["AUTH_EMAIL_TRANSPORT"];
  }
  if (requested === "capture") {
    return appEnv(env) === "production" ? ["AUTH_EMAIL_TRANSPORT"] : [];
  }
  if (requested !== "brevo") return ["AUTH_EMAIL_TRANSPORT"];
  const missing: string[] = [];
  if (!env.BREVO_API_KEY?.trim()) missing.push("BREVO_API_KEY");
  if (!env.AUTH_EMAIL_FROM || !EMAIL_RE.test(env.AUTH_EMAIL_FROM.trim())) {
    missing.push("AUTH_EMAIL_FROM");
  }
  if (!env.AUTH_EMAIL_FROM_NAME?.trim()) missing.push("AUTH_EMAIL_FROM_NAME");
  if (env.AUTH_EMAIL_REPLY_TO && !EMAIL_RE.test(env.AUTH_EMAIL_REPLY_TO.trim())) {
    missing.push("AUTH_EMAIL_REPLY_TO");
  }
  if (appEnv(env) === "preview" && parseAllowlist(env.AUTH_EMAIL_ALLOWLIST).length === 0) {
    missing.push("AUTH_EMAIL_ALLOWLIST");
  }
  return missing;
}

/** Parse AUTH_EMAIL_ALLOWLIST into normalized entries. */
export function parseAllowlist(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(",")
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => entry.length > 0);
}

/**
 * Allowlist match: an entry with "@" and a local part matches that
 * exact address; "@domain" or a bare "domain" matches any address at
 * that domain. Everything else does not match (fail closed).
 */
export function isAllowlistedRecipient(
  to: string,
  allowlist: string[],
): boolean {
  const address = to.trim().toLowerCase();
  const at = address.lastIndexOf("@");
  if (at <= 0) return false;
  const domain = address.slice(at + 1);
  return allowlist.some((entry) => {
    if (entry === address) return true;
    const entryDomain = entry.startsWith("@") ? entry.slice(1) : entry;
    return !entryDomain.includes("@") && entryDomain === domain;
  });
}

/**
 * Idempotency key for one logical message: same kind + recipient +
 * single-use token always maps to the same outbox row, so a retried
 * send never duplicates the email. The token itself is only hashed.
 */
export function dedupeKeyFor(message: AuthEmailMessage): string {
  return createHash("sha256")
    .update(`${message.kind}\n${message.to.trim().toLowerCase()}\n${message.token}`)
    .digest("hex");
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Plain-text + HTML bodies. One link only (the action URL), no images. */
export function renderAuthEmail(message: AuthEmailMessage): {
  subject: string;
  textContent: string;
  htmlContent: string;
} {
  if (message.kind === "password-otp") {
    const code = message.code ?? "";
    const footer =
      "This code expires in 10 minutes and can be used once. " +
      "If you did not request it, ignore this email.";
    return {
      subject: "Your Campus Duty recovery code",
      textContent: `Use this code to reset your Campus Duty password:\n\n${code}\n\n${footer}\n`,
      htmlContent:
        `<!doctype html><html><body>` +
        `<p>Use this code to reset your Campus Duty password:</p>` +
        `<p style="font-size:32px;font-weight:700;letter-spacing:6px">${escapeHtml(code)}</p>` +
        `<p>${escapeHtml(footer)}</p>` +
        `</body></html>`,
    };
  }
  const verification = message.kind === "verification";
  const subject = verification
    ? "Verify your Campus Duty email"
    : "Reset your Campus Duty password";
  const intro = verification
    ? "Confirm this email address for your Campus Duty account:"
    : "Reset the password for your Campus Duty account:";
  const action = verification ? "Verify email" : "Reset password";
  const footer =
    "This link expires in 1 hour and can be used once. " +
    "If you did not request it, ignore this email.";
  return {
    subject,
    textContent: `${intro}\n\n${message.url}\n\n${footer}\n`,
    htmlContent:
      `<!doctype html><html><body>` +
      `<p>${escapeHtml(intro)}</p>` +
      `<p><a href="${escapeHtml(message.url)}">${escapeHtml(action)}</a></p>` +
      `<p>${escapeHtml(footer)}</p>` +
      `</body></html>`,
  };
}

export interface BrevoConfig {
  apiKey: string;
  fromEmail: string;
  fromName: string;
  replyTo?: string;
  /** Preview recipient gate; enforced only when appEnv is preview. */
  allowlist: string[];
  appEnv: string;
}

export type FetchLike = (
  url: string,
  init: {
    method: string;
    headers: Record<string, string>;
    body: string;
    signal?: AbortSignal;
  },
) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

const BREVO_SEND_URL = "https://api.brevo.com/v3/smtp/email";

/**
 * Brevo transport with a durable outbox. Order is deliberate:
 * enqueue (or find the deduped row) -> mark sending/attempt ->
 * Brevo call -> mark sent/failed. A row already 'sent' or
 * 'suppressed' is returned as-is without another provider call.
 * A failed attempt marks the row 'failed' with a backoff
 * next_attempt_at and throws a sanitized error (no provider body,
 * no key) so the caller can surface/retry; the row stays for a
 * future retry worker.
 */
export class BrevoEmailTransport implements AuthEmailTransport {
  constructor(
    private readonly config: BrevoConfig,
    private readonly pool: OutboxPool,
    private readonly fetchFn: FetchLike = (url, init) => fetch(url, init),
  ) {}

  async send(message: AuthEmailMessage): Promise<void> {
    const dedupeKey = dedupeKeyFor(message);
    const suppressed =
      this.config.appEnv === "preview" &&
      !isAllowlistedRecipient(message.to, this.config.allowlist);
    const inserted = await this.pool.query(
      `INSERT INTO auth.email_outbox
         (kind, to_email, url, token, user_id, status, dedupe_key,
          attempts, next_attempt_at, last_error)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 0, $8, $9)
       ON CONFLICT (dedupe_key) DO UPDATE SET updated_at = now()
       RETURNING id, status, attempts`,
      [
        message.kind,
        message.to,
        message.url,
        message.token,
        message.userId,
        suppressed ? "suppressed" : "queued",
        dedupeKey,
        suppressed ? null : new Date(),
        suppressed ? "preview_allowlist" : null,
      ],
    );
    const row = rowsOf(inserted)[0];
    const id = row?.id;
    if (typeof id !== "string" || id.length === 0) {
      throw new Error("auth email outbox enqueue failed");
    }
    if (row.status === "sent" || row.status === "suppressed") return;

    // Claim the row so a concurrent duplicate send does not call the
    // provider twice; a stale 'sending' claim (>5 minutes, crashed
    // attempt) may be reclaimed.
    const attempt = await this.pool.query(
      `UPDATE auth.email_outbox
          SET status = 'sending', attempts = attempts + 1,
              last_attempt_at = now(), updated_at = now()
        WHERE id = $1
          AND (status <> 'sending'
               OR last_attempt_at IS NULL
               OR last_attempt_at < now() - interval '5 minutes')
        RETURNING attempts`,
      [id],
    );
    const claimed = rowsOf(attempt)[0];
    if (!claimed) return; // another attempt is already in flight
    const attempts = Number(claimed.attempts ?? 1);

    const { subject, textContent, htmlContent } = renderAuthEmail(message);
    const payload: Record<string, unknown> = {
      sender: { email: this.config.fromEmail, name: this.config.fromName },
      to: [{ email: message.to }],
      subject,
      textContent,
      htmlContent,
    };
    if (this.config.replyTo) payload.replyTo = { email: this.config.replyTo };

    let providerMessageId: string | null = null;
    let failure: string | null = null;
    try {
      const response = await this.fetchFn(BREVO_SEND_URL, {
        method: "POST",
        headers: {
          "api-key": this.config.apiKey,
          "content-type": "application/json",
          accept: "application/json",
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(10_000),
      });
      if (response.ok === false) {
        failure = `brevo_http_${response.status}`;
      } else {
        const body = (await response.json().catch(() => null)) as
          | { messageId?: unknown }
          | null;
        providerMessageId =
          typeof body?.messageId === "string" ? body.messageId : null;
      }
    } catch (error) {
      failure =
        error instanceof Error && error.name === "TimeoutError"
          ? "brevo_timeout"
          : "brevo_network_error";
    }

    if (failure === null) {
      await this.pool.query(
        `UPDATE auth.email_outbox
            SET status = 'sent', sent_at = now(), last_error = NULL,
                provider_message_id = $2, next_attempt_at = NULL,
                updated_at = now()
          WHERE id = $1`,
        [id, providerMessageId],
      );
      return;
    }
    const backoffMinutes = Math.min(2 ** attempts, 60);
    await this.pool.query(
      `UPDATE auth.email_outbox
          SET status = 'failed', last_error = $2,
              next_attempt_at = now() + ($3 || ' minutes')::interval,
              updated_at = now()
        WHERE id = $1`,
      [id, failure, String(backoffMinutes)],
    );
    throw new Error(`auth email delivery failed (${failure}); queued in outbox`);
  }
}

/**
 * Transport selection from env. Brevo requires the outbox pool
 * (durable enqueue first); without it, or with incomplete Brevo env,
 * selection fails closed instead of sending unrecorded mail.
 */
export function selectEmailTransport(
  env: Record<string, string | undefined>,
  pool?: OutboxPool,
  fetchFn?: FetchLike,
): AuthEmailTransport {
  const requested = env.AUTH_EMAIL_TRANSPORT?.trim().toLowerCase();
  if (requested === "brevo") {
    const missing = missingEmailEnv(env);
    if (missing.length > 0 || !pool) {
      return new NotConfiguredEmailTransport(
        pool ? missing : [...missing, "AUTH_DATABASE_URL"],
      );
    }
    return new BrevoEmailTransport(
      {
        apiKey: env.BREVO_API_KEY as string,
        fromEmail: (env.AUTH_EMAIL_FROM as string).trim(),
        fromName: (env.AUTH_EMAIL_FROM_NAME as string).trim(),
        replyTo: env.AUTH_EMAIL_REPLY_TO?.trim() || undefined,
        allowlist: parseAllowlist(env.AUTH_EMAIL_ALLOWLIST),
        appEnv: appEnv(env),
      },
      pool,
      fetchFn,
    );
  }
  const capture =
    (requested === "capture" && appEnv(env) !== "production") ||
    ((requested === undefined || requested === "") &&
      CAPTURE_ENVS.has(appEnv(env)));
  if (!capture) return new NotConfiguredEmailTransport(missingEmailEnv(env));
  return pool ? new PgEmailOutbox(pool) : new InMemoryEmailOutbox();
}
