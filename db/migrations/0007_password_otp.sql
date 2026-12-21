-- Forgot password email OTP recovery.
-- Codes are stored only as HMAC-SHA256 hashes. Expiry and attempt
-- limits are enforced in api/_lib/password-otp.ts and by checks here.
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE SCHEMA IF NOT EXISTS auth;

CREATE TABLE IF NOT EXISTS auth.password_otp (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth."user" (id) ON DELETE CASCADE,
  code_hash TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0 AND attempts <= 5),
  consumed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_auth_password_otp_user_created
  ON auth.password_otp (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_auth_password_otp_active
  ON auth.password_otp (user_id, expires_at)
  WHERE consumed_at IS NULL;

-- Allow OTP messages in durable email outbox. Token column stores
-- code hash only, never the 6 digit code.
DO $$
DECLARE c TEXT;
BEGIN
  FOR c IN
    SELECT conname FROM pg_constraint
     WHERE conrelid = 'auth.email_outbox'::regclass
       AND contype = 'c'
       AND pg_get_constraintdef(oid) LIKE '%kind%'
  LOOP
    EXECUTE format('ALTER TABLE auth.email_outbox DROP CONSTRAINT %I', c);
  END LOOP;
END $$;
ALTER TABLE auth.email_outbox
  ADD CONSTRAINT ck_auth_email_outbox_kind
  CHECK (kind IN ('verification', 'reset-password', 'password-otp'));

REVOKE ALL ON auth.password_otp FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cd_auth') THEN
    GRANT USAGE ON SCHEMA auth TO cd_auth;
    GRANT SELECT, INSERT, UPDATE, DELETE ON auth.password_otp TO cd_auth;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cd_app') THEN
    REVOKE ALL ON auth.password_otp FROM cd_app;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cd_runtime') THEN
    REVOKE ALL ON auth.password_otp FROM cd_runtime;
  END IF;
END $$;
ALTER TABLE auth.password_otp ENABLE ROW LEVEL SECURITY;
ALTER TABLE auth.password_otp FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS cd_auth_all ON auth.password_otp;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cd_auth') THEN
    EXECUTE 'CREATE POLICY cd_auth_all ON auth.password_otp '
            'TO cd_auth USING (true) WITH CHECK (true)';
  END IF;
END $$;
