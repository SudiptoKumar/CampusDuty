-- Campus Duty Stage 1.8: Better Auth schema (local synthetic stage).
-- NOT applied to any live database in this stage.
--
-- Role contract (recovery plan): cd_auth is the ONLY login role with
-- access to the auth schema (password hashes, sessions, tokens).
-- AUTH_DATABASE_URL = cd_auth pooled connection. cd_runtime /
-- cd_app (app data) get zero grants here, and cd_auth gets no grants
-- on public app tables. Created WITHOUT a password; Karn sets it in
-- the Neon console (never in Git/chat).
--
-- Column names are snake_case via AUTH_FIELD_MAP in
-- api/_lib/better-auth.ts. IDs are UUIDs (generateId: "uuid") so
-- imported Supabase user UUIDs are preserved verbatim.

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE SCHEMA IF NOT EXISTS auth;

DO $$ BEGIN
  CREATE ROLE cd_auth LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE
    NOREPLICATION NOBYPASSRLS INHERIT;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
ALTER ROLE cd_auth LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE
  NOREPLICATION NOBYPASSRLS INHERIT;

REVOKE ALL ON SCHEMA auth FROM PUBLIC;
GRANT USAGE ON SCHEMA auth TO cd_auth;

CREATE TABLE IF NOT EXISTS auth."user" (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  email_verified BOOLEAN NOT NULL DEFAULT false,
  image TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- 'new-signup' only via the sign-up endpoint (Better Auth default);
  -- identity-import writes 'imported' so migrated role-less users
  -- stay role_pending (G16). Apply before any identity import.
  origin TEXT NOT NULL DEFAULT 'new-signup'
    CHECK (origin IN ('new-signup', 'imported'))
);

CREATE TABLE IF NOT EXISTS auth.session (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  expires_at TIMESTAMPTZ NOT NULL,
  token TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ip_address TEXT,
  user_agent TEXT,
  user_id UUID NOT NULL REFERENCES auth."user" (id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_auth_session_user ON auth.session (user_id);

CREATE TABLE IF NOT EXISTS auth.account (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id TEXT NOT NULL,
  provider_id TEXT NOT NULL,
  user_id UUID NOT NULL REFERENCES auth."user" (id) ON DELETE CASCADE,
  access_token TEXT,
  refresh_token TEXT,
  id_token TEXT,
  access_token_expires_at TIMESTAMPTZ,
  refresh_token_expires_at TIMESTAMPTZ,
  scope TEXT,
  -- Credential password hash: scrypt for new passwords, imported
  -- legacy bcrypt ($2...) until first successful sign-in upgrades it.
  password TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (provider_id, account_id)
);
CREATE INDEX IF NOT EXISTS idx_auth_account_user ON auth.account (user_id);

CREATE TABLE IF NOT EXISTS auth.verification (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  identifier TEXT NOT NULL,
  value TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_auth_verification_identifier
  ON auth.verification (identifier);

-- Database-backed rate limiting (cross-instance on Vercel).
CREATE TABLE IF NOT EXISTS auth.rate_limit (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  key TEXT NOT NULL UNIQUE,
  count INTEGER NOT NULL,
  last_request BIGINT NOT NULL
);

-- Local email capture ONLY (no provider wired yet; Brevo later).
-- Rows contain live single-use tokens: capture is for local/preview
-- synthetic use, purge after use, never enable against real accounts.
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
CREATE INDEX IF NOT EXISTS idx_auth_email_outbox_created
  ON auth.email_outbox (created_at);

-- Repair pass: origin marker for tables created before it existed.
-- Existing rows on a pre-import branch are genuine signups, so the
-- new-signup default is correct there; identity import must run
-- only after this migration and writes origin='imported' itself.
ALTER TABLE auth."user" ADD COLUMN IF NOT EXISTS origin TEXT
  NOT NULL DEFAULT 'new-signup'
  CHECK (origin IN ('new-signup', 'imported'));

-- Repair pass: CREATE TABLE IF NOT EXISTS above does not add the id
-- default to tables that already exist (e.g. created by an earlier
-- equivalent script without it), and Better Auth inserts rely on
-- the database default. Re-assert gen_random_uuid() on every auth
-- table id; idempotent and safe to re-apply on a live branch.
ALTER TABLE auth."user" ALTER COLUMN id SET DEFAULT gen_random_uuid();
ALTER TABLE auth.session ALTER COLUMN id SET DEFAULT gen_random_uuid();
ALTER TABLE auth.account ALTER COLUMN id SET DEFAULT gen_random_uuid();
ALTER TABLE auth.verification ALTER COLUMN id SET DEFAULT gen_random_uuid();
ALTER TABLE auth.rate_limit ALTER COLUMN id SET DEFAULT gen_random_uuid();
ALTER TABLE auth.email_outbox ALTER COLUMN id SET DEFAULT gen_random_uuid();

REVOKE ALL ON ALL TABLES IN SCHEMA auth FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE, DELETE
  ON auth."user", auth.session, auth.account, auth.verification,
     auth.rate_limit, auth.email_outbox
  TO cd_auth;
-- cd_auth gets exactly those table grants and nothing beyond them:
-- no CREATE on the auth schema, no public-schema usage, and (via
-- 0002's revokes) no read on public.profiles/tasks or any app table.
REVOKE CREATE ON SCHEMA auth FROM cd_auth;
REVOKE ALL ON SCHEMA public FROM PUBLIC;
REVOKE ALL ON SCHEMA public FROM cd_auth;
-- App runtime must never read hashes/sessions/tokens. Guarded so
-- this file also applies standalone before 0002 creates the roles.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cd_app') THEN
    REVOKE ALL ON ALL TABLES IN SCHEMA auth FROM cd_app;
    REVOKE ALL ON SCHEMA auth FROM cd_app;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cd_runtime') THEN
    REVOKE ALL ON ALL TABLES IN SCHEMA auth FROM cd_runtime;
    REVOKE ALL ON SCHEMA auth FROM cd_runtime;
  END IF;
END $$;

-- RLS defence in depth: canonical schema is "auth" (code schemaName
-- "auth"); cd_auth is the login ROLE name, not a schema. FORCE RLS
-- with a single cd_auth policy per table; other roles have no
-- grants and no policy, so default-deny applies twice.
DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['user','session','account','verification','rate_limit','email_outbox']
  LOOP
    EXECUTE format('ALTER TABLE auth.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE auth.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS cd_auth_all ON auth.%I', t);
    EXECUTE format(
      'CREATE POLICY cd_auth_all ON auth.%I TO cd_auth USING (true) WITH CHECK (true)', t);
  END LOOP;
END $$;
