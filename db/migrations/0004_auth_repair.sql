-- Campus Duty Stage 1.9A-H: forward repair of the Better Auth schema.
--
-- 0003_better_auth.sql is NOT rewritten. This migration converges a
-- database where 0003 applied cleanly, partially, or where the auth
-- tables were pre-created by another equivalent script (missing id
-- defaults, missing origin marker, missing rate_limit/email_outbox,
-- missing grants/RLS) onto the same contract. Every statement is
-- idempotent and safe to re-apply.
--
-- Role contract (unchanged): cd_auth is the ONLY login role with
-- access to the auth schema. cd_app/cd_runtime get zero grants here;
-- cd_auth gets no public-schema usage. Created WITHOUT a password;
-- the owner sets it in the Neon console (never in Git/chat).

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE SCHEMA IF NOT EXISTS auth;

DO $$ BEGIN
  CREATE ROLE cd_auth LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE
    NOREPLICATION NOBYPASSRLS INHERIT;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Neon-safe role repair: the Neon project owner is not a superuser,
-- and PostgreSQL rejects even a no-op ALTER ROLE ... NOSUPERUSER /
-- NOREPLICATION / NOBYPASSRLS from a non-superuser ("only superusers
-- can change superuser status"). The CREATE above already establishes
-- the safe attributes, so only alter what actually differs:
--   * already-correct role (the normal Neon case): no ALTER at all;
--   * superuser migration owner: full ALTER;
--   * non-superuser owner: alter only the attributes it may change
--     (LOGIN / CREATEDB / CREATEROLE / INHERIT);
--   * a role that is somehow SUPERUSER / REPLICATION / BYPASSRLS
--     under a non-superuser owner cannot be repaired here: fail
--     loudly instead of silently accepting a privileged auth role.
DO $$
DECLARE
  r RECORD;
  owner_is_super BOOLEAN;
BEGIN
  SELECT rolcanlogin, rolsuper, rolcreatedb, rolcreaterole,
         rolreplication, rolbypassrls, rolinherit
    INTO r
    FROM pg_roles WHERE rolname = 'cd_auth';
  SELECT rolsuper INTO owner_is_super
    FROM pg_roles WHERE rolname = current_user;

  IF r.rolsuper OR r.rolreplication OR r.rolbypassrls THEN
    IF NOT owner_is_super THEN
      RAISE EXCEPTION
        'cd_auth has privileged attributes (superuser/replication/'
        'bypassrls) and migration owner % is not a superuser; '
        'a superuser must run: ALTER ROLE cd_auth NOSUPERUSER '
        'NOREPLICATION NOBYPASSRLS', current_user;
    END IF;
    ALTER ROLE cd_auth LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE
      NOREPLICATION NOBYPASSRLS INHERIT;
  ELSIF NOT r.rolcanlogin OR r.rolcreatedb OR r.rolcreaterole
        OR NOT r.rolinherit THEN
    BEGIN
      IF owner_is_super THEN
        ALTER ROLE cd_auth LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE
          NOREPLICATION NOBYPASSRLS INHERIT;
      ELSE
        -- Neon owner path: only attributes a non-superuser may set.
        ALTER ROLE cd_auth LOGIN NOCREATEDB NOCREATEROLE INHERIT;
      END IF;
    EXCEPTION WHEN insufficient_privilege THEN
      RAISE EXCEPTION
        'cd_auth role attributes need repair but migration owner % '
        'cannot alter the role; run the ALTER ROLE as a privileged '
        'owner', current_user;
    END;
  END IF;
END $$;

REVOKE ALL ON SCHEMA auth FROM PUBLIC;
GRANT USAGE ON SCHEMA auth TO cd_auth;
REVOKE CREATE ON SCHEMA auth FROM cd_auth;

-- Existence first: create any missing table with the full shape.
CREATE TABLE IF NOT EXISTS auth."user" (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  email_verified BOOLEAN NOT NULL DEFAULT false,
  image TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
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
  password TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (provider_id, account_id)
);
CREATE TABLE IF NOT EXISTS auth.verification (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  identifier TEXT NOT NULL,
  value TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS auth.rate_limit (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  key TEXT NOT NULL UNIQUE,
  count INTEGER NOT NULL,
  last_request BIGINT NOT NULL
);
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

-- Column repair for tables that pre-date a column (CREATE TABLE IF
-- NOT EXISTS above is a no-op for them).
ALTER TABLE auth."user" ADD COLUMN IF NOT EXISTS name TEXT;
ALTER TABLE auth."user" ADD COLUMN IF NOT EXISTS email TEXT;
ALTER TABLE auth."user" ADD COLUMN IF NOT EXISTS email_verified BOOLEAN DEFAULT false;
ALTER TABLE auth."user" ADD COLUMN IF NOT EXISTS image TEXT;
ALTER TABLE auth."user" ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT now();
ALTER TABLE auth."user" ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT now();
ALTER TABLE auth."user" ADD COLUMN IF NOT EXISTS origin TEXT DEFAULT 'new-signup';

ALTER TABLE auth.session ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ;
ALTER TABLE auth.session ADD COLUMN IF NOT EXISTS token TEXT;
ALTER TABLE auth.session ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT now();
ALTER TABLE auth.session ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT now();
ALTER TABLE auth.session ADD COLUMN IF NOT EXISTS ip_address TEXT;
ALTER TABLE auth.session ADD COLUMN IF NOT EXISTS user_agent TEXT;
ALTER TABLE auth.session ADD COLUMN IF NOT EXISTS user_id UUID;

ALTER TABLE auth.account ADD COLUMN IF NOT EXISTS account_id TEXT;
ALTER TABLE auth.account ADD COLUMN IF NOT EXISTS provider_id TEXT;
ALTER TABLE auth.account ADD COLUMN IF NOT EXISTS user_id UUID;
ALTER TABLE auth.account ADD COLUMN IF NOT EXISTS access_token TEXT;
ALTER TABLE auth.account ADD COLUMN IF NOT EXISTS refresh_token TEXT;
ALTER TABLE auth.account ADD COLUMN IF NOT EXISTS id_token TEXT;
ALTER TABLE auth.account ADD COLUMN IF NOT EXISTS access_token_expires_at TIMESTAMPTZ;
ALTER TABLE auth.account ADD COLUMN IF NOT EXISTS refresh_token_expires_at TIMESTAMPTZ;
ALTER TABLE auth.account ADD COLUMN IF NOT EXISTS scope TEXT;
ALTER TABLE auth.account ADD COLUMN IF NOT EXISTS password TEXT;
ALTER TABLE auth.account ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT now();
ALTER TABLE auth.account ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT now();

ALTER TABLE auth.verification ADD COLUMN IF NOT EXISTS identifier TEXT;
ALTER TABLE auth.verification ADD COLUMN IF NOT EXISTS value TEXT;
ALTER TABLE auth.verification ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ;
ALTER TABLE auth.verification ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT now();
ALTER TABLE auth.verification ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT now();

ALTER TABLE auth.rate_limit ADD COLUMN IF NOT EXISTS key TEXT;
ALTER TABLE auth.rate_limit ADD COLUMN IF NOT EXISTS count INTEGER;
ALTER TABLE auth.rate_limit ADD COLUMN IF NOT EXISTS last_request BIGINT;

ALTER TABLE auth.email_outbox ADD COLUMN IF NOT EXISTS kind TEXT;
ALTER TABLE auth.email_outbox ADD COLUMN IF NOT EXISTS to_email TEXT;
ALTER TABLE auth.email_outbox ADD COLUMN IF NOT EXISTS url TEXT;
ALTER TABLE auth.email_outbox ADD COLUMN IF NOT EXISTS token TEXT;
ALTER TABLE auth.email_outbox ADD COLUMN IF NOT EXISTS user_id UUID;
ALTER TABLE auth.email_outbox ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'captured';
ALTER TABLE auth.email_outbox ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT now();
ALTER TABLE auth.email_outbox ADD COLUMN IF NOT EXISTS sent_at TIMESTAMPTZ;

-- Origin marker: rows predating it on a pre-import branch are
-- genuine signups; identity-import writes 'imported' itself and must
-- run only after this repair. Backfill, default, NOT NULL, check.
UPDATE auth."user" SET origin = 'new-signup'
 WHERE origin IS NULL OR origin NOT IN ('new-signup', 'imported');
ALTER TABLE auth."user" ALTER COLUMN origin SET DEFAULT 'new-signup';
ALTER TABLE auth."user" ALTER COLUMN origin SET NOT NULL;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                  WHERE conname = 'ck_auth_user_origin'
                    AND conrelid = 'auth."user"'::regclass) THEN
    ALTER TABLE auth."user" ADD CONSTRAINT ck_auth_user_origin
      CHECK (origin IN ('new-signup', 'imported'));
  END IF;
END $$;

-- id defaults: Better Auth inserts rely on the database default when
-- it does not supply an id. Re-assert on every auth table.
ALTER TABLE auth."user" ALTER COLUMN id SET DEFAULT gen_random_uuid();
ALTER TABLE auth.session ALTER COLUMN id SET DEFAULT gen_random_uuid();
ALTER TABLE auth.account ALTER COLUMN id SET DEFAULT gen_random_uuid();
ALTER TABLE auth.verification ALTER COLUMN id SET DEFAULT gen_random_uuid();
ALTER TABLE auth.rate_limit ALTER COLUMN id SET DEFAULT gen_random_uuid();
ALTER TABLE auth.email_outbox ALTER COLUMN id SET DEFAULT gen_random_uuid();

-- Timestamp/flag defaults for pre-created tables.
ALTER TABLE auth."user" ALTER COLUMN email_verified SET DEFAULT false;
ALTER TABLE auth."user" ALTER COLUMN created_at SET DEFAULT now();
ALTER TABLE auth."user" ALTER COLUMN updated_at SET DEFAULT now();
ALTER TABLE auth.session ALTER COLUMN created_at SET DEFAULT now();
ALTER TABLE auth.session ALTER COLUMN updated_at SET DEFAULT now();
ALTER TABLE auth.account ALTER COLUMN created_at SET DEFAULT now();
ALTER TABLE auth.account ALTER COLUMN updated_at SET DEFAULT now();
ALTER TABLE auth.verification ALTER COLUMN created_at SET DEFAULT now();
ALTER TABLE auth.verification ALTER COLUMN updated_at SET DEFAULT now();
ALTER TABLE auth.rate_limit ALTER COLUMN count SET DEFAULT 0;
ALTER TABLE auth.rate_limit ALTER COLUMN last_request SET DEFAULT 0;
ALTER TABLE auth.email_outbox ALTER COLUMN status SET DEFAULT 'captured';
ALTER TABLE auth.email_outbox ALTER COLUMN created_at SET DEFAULT now();
UPDATE auth."user" SET email_verified = false WHERE email_verified IS NULL;
UPDATE auth.email_outbox SET status = 'captured'
 WHERE status IS NULL OR status = '';

-- Uniqueness + lookup indexes. A unique index that cannot build
-- (duplicate emails/tokens/keys already present) fails loudly here
-- instead of letting auth run on ambiguous identity rows.
CREATE UNIQUE INDEX IF NOT EXISTS uq_auth_user_email ON auth."user" (email);
CREATE UNIQUE INDEX IF NOT EXISTS uq_auth_session_token ON auth.session (token);
CREATE UNIQUE INDEX IF NOT EXISTS uq_auth_account_provider_account
  ON auth.account (provider_id, account_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_auth_rate_limit_key ON auth.rate_limit (key);
CREATE INDEX IF NOT EXISTS idx_auth_session_user ON auth.session (user_id);
CREATE INDEX IF NOT EXISTS idx_auth_account_user ON auth.account (user_id);
CREATE INDEX IF NOT EXISTS idx_auth_verification_identifier
  ON auth.verification (identifier);
CREATE INDEX IF NOT EXISTS idx_auth_email_outbox_created
  ON auth.email_outbox (created_at);

-- Foreign keys for pre-created tables that lacked them (orphan rows
-- fail loudly; they cannot belong to a real session/account).
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                  WHERE conname = 'fk_auth_session_user'
                    AND conrelid = 'auth.session'::regclass) THEN
    ALTER TABLE auth.session ADD CONSTRAINT fk_auth_session_user
      FOREIGN KEY (user_id) REFERENCES auth."user" (id) ON DELETE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                  WHERE conname = 'fk_auth_account_user'
                    AND conrelid = 'auth.account'::regclass) THEN
    ALTER TABLE auth.account ADD CONSTRAINT fk_auth_account_user
      FOREIGN KEY (user_id) REFERENCES auth."user" (id) ON DELETE CASCADE;
  END IF;
END $$;

-- Grants: exactly DML for cd_auth, nothing for anyone else.
REVOKE ALL ON ALL TABLES IN SCHEMA auth FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE, DELETE
  ON auth."user", auth.session, auth.account, auth.verification,
     auth.rate_limit, auth.email_outbox
  TO cd_auth;
REVOKE ALL ON SCHEMA public FROM PUBLIC;
REVOKE ALL ON SCHEMA public FROM cd_auth;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cd_app') THEN
    GRANT USAGE ON SCHEMA public TO cd_app;
    REVOKE ALL ON ALL TABLES IN SCHEMA auth FROM cd_app;
    REVOKE ALL ON SCHEMA auth FROM cd_app;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cd_runtime') THEN
    REVOKE ALL ON ALL TABLES IN SCHEMA auth FROM cd_runtime;
    REVOKE ALL ON SCHEMA auth FROM cd_runtime;
  END IF;
END $$;

-- RLS defence in depth: FORCE RLS with a single cd_auth policy per
-- table; other roles have no grants and no policy (default deny).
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
