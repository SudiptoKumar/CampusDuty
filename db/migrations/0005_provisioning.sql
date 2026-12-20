-- Campus Duty Stage 1.9A-H: provisioning function, forward-ensured.
--
-- cd_private.provision_user(display_name, grant_default_student,
-- profile_email) is the exact function the API calls:
-- - api/_lib/provision-signup.ts (sign-up hook, grant=true),
-- - api/_lib/db.ts withUserDb (grant only for a proven new signup),
-- - api/_lib/db.ts readBootstrapData (same eligibility).
-- 0002_canonical.sql defined it; this migration re-asserts the same
-- definition idempotently so a database that reached 0003/0004
-- without the canonical function (or with the old 1-arg overload)
-- converges. 0002 is not rewritten.
--
-- Eligibility (G16 default deny): a profile-less identity is
-- provisioned only when it already holds a role, or when the server
-- asserts a proven new signup via grant_default_student=true (which
-- also inserts the default student role). The flag defaults to
-- FALSE and is a trusted server-side assertion, never client input:
-- an imported role-less identity raises role_pending (42501) and
-- inserts neither profile nor role until an explicit owner/admin
-- grant. An existing profile is returned unchanged; the student
-- role is added for it only under the same new-signup assertion
-- (signup-hook retry). Identity always comes from the
-- transaction-local app.user_id set from the verified session.

CREATE SCHEMA IF NOT EXISTS cd_private;
REVOKE ALL ON SCHEMA cd_private FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cd_app') THEN
    GRANT USAGE ON SCHEMA cd_private TO cd_app;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cd_auth') THEN
    REVOKE ALL ON SCHEMA cd_private FROM cd_auth;
  END IF;
END $$;

-- ON CONFLICT targets the function relies on.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                  WHERE conname = 'uq_profiles_user_id'
                    AND conrelid = 'public.profiles'::regclass) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT uq_profiles_user_id UNIQUE (user_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                  WHERE conname = 'uq_user_roles_user_id_role'
                    AND conrelid = 'public.user_roles'::regclass) THEN
    ALTER TABLE public.user_roles
      ADD CONSTRAINT uq_user_roles_user_id_role UNIQUE (user_id, role);
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS idx_profiles_user_id ON public.profiles (user_id);
CREATE INDEX IF NOT EXISTS idx_user_roles_user_id ON public.user_roles (user_id);

-- Identity helper the function depends on (same definition as 0002).
CREATE OR REPLACE FUNCTION cd_private.current_user_id() RETURNS UUID
LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT NULLIF(pg_catalog.current_setting('app.user_id', true), '')::uuid
$$;

DROP FUNCTION IF EXISTS cd_private.provision_user(TEXT);
CREATE OR REPLACE FUNCTION cd_private.provision_user(
  display_name TEXT DEFAULT 'Student',
  grant_default_student BOOLEAN DEFAULT false,
  profile_email TEXT DEFAULT NULL)
RETURNS UUID LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $$
DECLARE uid UUID := cd_private.current_user_id(); pid UUID;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'provision_user requires app.user_id'; END IF;
  SELECT id INTO pid FROM public.profiles WHERE user_id = uid;
  IF pid IS NOT NULL THEN
    IF COALESCE(grant_default_student, false) THEN
      INSERT INTO public.user_roles (user_id, role) VALUES (uid, 'student')
        ON CONFLICT (user_id, role) DO NOTHING;
    END IF;
    RETURN pid;
  END IF;
  IF NOT COALESCE(grant_default_student, false)
     AND NOT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = uid) THEN
    RAISE EXCEPTION 'role_pending: no role grant for this identity'
      USING ERRCODE = '42501';
  END IF;
  INSERT INTO public.profiles (user_id, name, email)
    VALUES (uid,
            COALESCE(NULLIF(pg_catalog.btrim(display_name), ''), 'Student'),
            profile_email)
    ON CONFLICT (user_id) DO NOTHING;
  IF COALESCE(grant_default_student, false) THEN
    INSERT INTO public.user_roles (user_id, role) VALUES (uid, 'student')
      ON CONFLICT (user_id, role) DO NOTHING;
  END IF;
  SELECT id INTO pid FROM public.profiles WHERE user_id = uid;
  RETURN pid;
END $$;

COMMENT ON FUNCTION cd_private.provision_user(TEXT, BOOLEAN, TEXT) IS
  'Idempotent profile provisioning. grant_default_student=true is a '
  'trusted server assertion of a proven new signup; imported '
  'role-less identities raise role_pending (42501) and get neither '
  'profile nor role.';

-- Execute: app runtime (via cd_app) only. cd_auth (auth schema) and
-- PUBLIC get nothing; the SECURITY DEFINER owner does the writes.
REVOKE ALL ON FUNCTION cd_private.current_user_id() FROM PUBLIC;
REVOKE ALL ON FUNCTION cd_private.provision_user(TEXT, BOOLEAN, TEXT) FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cd_auth') THEN
    REVOKE ALL ON FUNCTION cd_private.current_user_id() FROM cd_auth;
    REVOKE ALL ON FUNCTION cd_private.provision_user(TEXT, BOOLEAN, TEXT) FROM cd_auth;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cd_app') THEN
    GRANT EXECUTE ON FUNCTION cd_private.current_user_id() TO cd_app;
    GRANT EXECUTE ON FUNCTION cd_private.provision_user(TEXT, BOOLEAN, TEXT) TO cd_app;
  END IF;
END $$;
