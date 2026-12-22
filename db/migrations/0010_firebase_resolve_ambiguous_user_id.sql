-- Fix 0009: RETURNS TABLE(user_id) made unqualified profiles.user_id
-- ambiguous in the display-name UPDATE, so linking an existing
-- profile (and every later sign-in) threw and the API answered
-- 503 not_configured. Reapply the corrected function verbatim.
-- Campus Duty: Firebase display name sync to Neon profile.
-- Maps a verified Firebase UID to the existing Neon user UUID.
-- Linking rule: a verified email that matches exactly one existing
-- profile links to that account, so imported users keep classes,
-- tasks and roles. Otherwise a new UUID profile + student role is
-- created. Unverified email never links to an existing account.

CREATE TABLE IF NOT EXISTS public.firebase_identities (
  firebase_uid TEXT PRIMARY KEY,
  user_id UUID NOT NULL UNIQUE,
  email TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.firebase_identities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.firebase_identities FORCE ROW LEVEL SECURITY;
-- No policies for app roles: only the SECURITY DEFINER function
-- below (owner) reads/writes this table.

CREATE SCHEMA IF NOT EXISTS cd_private;
REVOKE ALL ON SCHEMA cd_private FROM PUBLIC;

CREATE OR REPLACE FUNCTION cd_private.resolve_firebase_user(
  p_firebase_uid TEXT,
  p_email TEXT,
  p_name TEXT,
  p_email_verified BOOLEAN)
RETURNS TABLE (user_id UUID, created BOOLEAN)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  existing_uid UUID;
  linked_uid UUID;
  new_uid UUID;
  email_norm TEXT := NULLIF(pg_catalog.lower(pg_catalog.btrim(COALESCE(p_email, ''))), '');
BEGIN
  IF p_firebase_uid IS NULL OR pg_catalog.btrim(p_firebase_uid) = '' THEN
    RAISE EXCEPTION 'firebase uid required';
  END IF;

  SELECT fi.user_id INTO existing_uid
    FROM public.firebase_identities fi
   WHERE fi.firebase_uid = p_firebase_uid;
  IF existing_uid IS NOT NULL THEN
    UPDATE public.profiles AS prof
       SET name = pg_catalog.btrim(p_name)
     WHERE prof.user_id = existing_uid
       AND NULLIF(pg_catalog.btrim(COALESCE(p_name, '')), '') IS NOT NULL
       AND (prof.name IS NULL OR pg_catalog.btrim(prof.name) = '' OR pg_catalog.lower(pg_catalog.btrim(prof.name)) = 'student');
    RETURN QUERY SELECT existing_uid, false;
    RETURN;
  END IF;

  -- Link to an imported account only on a verified email match.
  IF COALESCE(p_email_verified, false) AND email_norm IS NOT NULL THEN
    SELECT p.user_id INTO linked_uid
      FROM public.profiles p
     WHERE pg_catalog.lower(p.email) = email_norm
     LIMIT 2;
    IF linked_uid IS NOT NULL
       AND (SELECT count(*) FROM public.profiles p
             WHERE pg_catalog.lower(p.email) = email_norm) = 1
       AND NOT EXISTS (SELECT 1 FROM public.firebase_identities fi
                        WHERE fi.user_id = linked_uid) THEN
      INSERT INTO public.firebase_identities (firebase_uid, user_id, email)
      VALUES (p_firebase_uid, linked_uid, email_norm)
      ON CONFLICT (firebase_uid) DO NOTHING;
      SELECT fi.user_id INTO existing_uid
        FROM public.firebase_identities fi
       WHERE fi.firebase_uid = p_firebase_uid;
      UPDATE public.profiles AS prof
         SET name = pg_catalog.btrim(p_name)
       WHERE prof.user_id = existing_uid
         AND NULLIF(pg_catalog.btrim(COALESCE(p_name, '')), '') IS NOT NULL
         AND (prof.name IS NULL OR pg_catalog.btrim(prof.name) = '' OR pg_catalog.lower(pg_catalog.btrim(prof.name)) = 'student');
      RETURN QUERY SELECT existing_uid, false;
      RETURN;
    END IF;
  END IF;

  -- New account: fresh UUID, profile and default student role.
  new_uid := pg_catalog.gen_random_uuid();
  INSERT INTO public.firebase_identities (firebase_uid, user_id, email)
  VALUES (p_firebase_uid, new_uid, email_norm)
  ON CONFLICT (firebase_uid) DO NOTHING;
  SELECT fi.user_id INTO existing_uid
    FROM public.firebase_identities fi
   WHERE fi.firebase_uid = p_firebase_uid;
  IF existing_uid <> new_uid THEN
    -- Concurrent first sign-in won the race; use its identity.
    RETURN QUERY SELECT existing_uid, false;
    RETURN;
  END IF;
  INSERT INTO public.profiles (user_id, name, email)
  VALUES (new_uid,
          COALESCE(NULLIF(pg_catalog.btrim(COALESCE(p_name, '')), ''), 'Student'),
          email_norm)
  ON CONFLICT DO NOTHING;
  INSERT INTO public.user_roles (user_id, role) VALUES (new_uid, 'student')
  ON CONFLICT DO NOTHING;
  RETURN QUERY SELECT new_uid, true;
END $$;

REVOKE ALL ON FUNCTION cd_private.resolve_firebase_user(TEXT, TEXT, TEXT, BOOLEAN) FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cd_app') THEN
    GRANT USAGE ON SCHEMA cd_private TO cd_app;
    GRANT EXECUTE ON FUNCTION cd_private.resolve_firebase_user(TEXT, TEXT, TEXT, BOOLEAN) TO cd_app;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cd_runtime') THEN
    GRANT USAGE ON SCHEMA cd_private TO cd_runtime;
    GRANT EXECUTE ON FUNCTION cd_private.resolve_firebase_user(TEXT, TEXT, TEXT, BOOLEAN) TO cd_runtime;
  END IF;
END $$;
