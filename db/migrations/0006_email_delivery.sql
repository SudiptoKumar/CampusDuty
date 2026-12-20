-- Campus Duty Stage 1.9A-H: durable auth email delivery outbox.
--
-- Extends auth.email_outbox (0003/0004 capture table) into the
-- durable queue the Brevo transport writes before every send
-- attempt (api/_lib/email-transport.ts):
--   status              captured | queued | sending | sent | failed | suppressed
--   attempts            provider attempts so far
--   next_attempt_at     earliest retry time after a failure
--   last_attempt_at     last provider attempt time
--   last_error          sanitized failure code (e.g. brevo_http_401,
--                       preview_allowlist); never a provider body/key
--   provider_message_id Brevo messageId on success
--   dedupe_key          sha256(kind + recipient + token), UNIQUE:
--                       one logical message = one row, retries reuse it
--   updated_at          maintained by trigger
-- Idempotent and safe to re-apply. Rows contain live single-use
-- tokens (url/token): cd_auth-only access below is load-bearing.

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE SCHEMA IF NOT EXISTS auth;

CREATE TABLE IF NOT EXISTS auth.email_outbox (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kind TEXT NOT NULL CHECK (kind IN ('verification', 'reset-password')),
  to_email TEXT NOT NULL,
  url TEXT NOT NULL,
  token TEXT,
  user_id UUID,
  status TEXT NOT NULL DEFAULT 'captured',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  sent_at TIMESTAMPTZ
);

ALTER TABLE auth.email_outbox ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'captured';
ALTER TABLE auth.email_outbox ADD COLUMN IF NOT EXISTS attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE auth.email_outbox ADD COLUMN IF NOT EXISTS next_attempt_at TIMESTAMPTZ;
ALTER TABLE auth.email_outbox ADD COLUMN IF NOT EXISTS last_attempt_at TIMESTAMPTZ;
ALTER TABLE auth.email_outbox ADD COLUMN IF NOT EXISTS last_error TEXT;
ALTER TABLE auth.email_outbox ADD COLUMN IF NOT EXISTS provider_message_id TEXT;
ALTER TABLE auth.email_outbox ADD COLUMN IF NOT EXISTS dedupe_key TEXT;
ALTER TABLE auth.email_outbox ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE auth.email_outbox ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT now();
ALTER TABLE auth.email_outbox ADD COLUMN IF NOT EXISTS sent_at TIMESTAMPTZ;

ALTER TABLE auth.email_outbox ALTER COLUMN id SET DEFAULT gen_random_uuid();
ALTER TABLE auth.email_outbox ALTER COLUMN status SET DEFAULT 'captured';
ALTER TABLE auth.email_outbox ALTER COLUMN attempts SET DEFAULT 0;
ALTER TABLE auth.email_outbox ALTER COLUMN created_at SET DEFAULT now();
ALTER TABLE auth.email_outbox ALTER COLUMN updated_at SET DEFAULT now();

-- Normalize pre-existing rows before constraints/indexes.
UPDATE auth.email_outbox SET attempts = 0 WHERE attempts IS NULL OR attempts < 0;
UPDATE auth.email_outbox SET status = 'captured'
 WHERE status IS NULL OR status NOT IN
   ('captured', 'queued', 'sending', 'sent', 'failed', 'suppressed');
UPDATE auth.email_outbox SET updated_at = COALESCE(created_at, now())
 WHERE updated_at IS NULL;

-- Backfill dedupe keys for captured rows with the same hash the
-- transport computes, then make duplicates distinct (earliest row
-- keeps the plain key) so the unique index can build.
UPDATE auth.email_outbox
   SET dedupe_key = encode(
         digest(kind || E'\n' || lower(btrim(to_email)) || E'\n'
                || COALESCE(token, url), 'sha256'), 'hex')
 WHERE dedupe_key IS NULL;
WITH ranked AS (
  SELECT id,
         row_number() OVER (PARTITION BY dedupe_key
                            ORDER BY created_at, id) AS rn
    FROM auth.email_outbox
)
UPDATE auth.email_outbox o
   SET dedupe_key = o.dedupe_key || ':' || o.id::text
  FROM ranked r
 WHERE r.id = o.id AND r.rn > 1;

CREATE UNIQUE INDEX IF NOT EXISTS uq_auth_email_outbox_dedupe_key
  ON auth.email_outbox (dedupe_key);
CREATE INDEX IF NOT EXISTS idx_auth_email_outbox_created
  ON auth.email_outbox (created_at);
CREATE INDEX IF NOT EXISTS idx_auth_email_outbox_retry
  ON auth.email_outbox (status, next_attempt_at)
  WHERE status IN ('queued', 'failed');
CREATE INDEX IF NOT EXISTS idx_auth_email_outbox_provider_message
  ON auth.email_outbox (provider_message_id)
  WHERE provider_message_id IS NOT NULL;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                  WHERE conname = 'ck_auth_email_outbox_status'
                    AND conrelid = 'auth.email_outbox'::regclass) THEN
    ALTER TABLE auth.email_outbox ADD CONSTRAINT ck_auth_email_outbox_status
      CHECK (status IN
        ('captured', 'queued', 'sending', 'sent', 'failed', 'suppressed'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                  WHERE conname = 'ck_auth_email_outbox_attempts'
                    AND conrelid = 'auth.email_outbox'::regclass) THEN
    ALTER TABLE auth.email_outbox ADD CONSTRAINT ck_auth_email_outbox_attempts
      CHECK (attempts >= 0);
  END IF;
END $$;

-- updated_at maintenance.
CREATE OR REPLACE FUNCTION auth.email_outbox_touch() RETURNS TRIGGER
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  NEW.updated_at := pg_catalog.now();
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION auth.email_outbox_touch() FROM PUBLIC;
DROP TRIGGER IF EXISTS trg_auth_email_outbox_touch ON auth.email_outbox;
CREATE TRIGGER trg_auth_email_outbox_touch
  BEFORE UPDATE ON auth.email_outbox
  FOR EACH ROW EXECUTE FUNCTION auth.email_outbox_touch();

-- Grants/RLS: cd_auth DML only; app runtime roles get nothing (the
-- outbox holds live tokens). Guarded for standalone application.
REVOKE ALL ON auth.email_outbox FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cd_auth') THEN
    GRANT USAGE ON SCHEMA auth TO cd_auth;
    GRANT SELECT, INSERT, UPDATE, DELETE ON auth.email_outbox TO cd_auth;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cd_app') THEN
    REVOKE ALL ON auth.email_outbox FROM cd_app;
    REVOKE ALL ON SCHEMA auth FROM cd_app;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cd_runtime') THEN
    REVOKE ALL ON auth.email_outbox FROM cd_runtime;
    REVOKE ALL ON SCHEMA auth FROM cd_runtime;
  END IF;
END $$;
ALTER TABLE auth.email_outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE auth.email_outbox FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS cd_auth_all ON auth.email_outbox;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cd_auth') THEN
    EXECUTE 'CREATE POLICY cd_auth_all ON auth.email_outbox '
            'TO cd_auth USING (true) WITH CHECK (true)';
  END IF;
END $$;
