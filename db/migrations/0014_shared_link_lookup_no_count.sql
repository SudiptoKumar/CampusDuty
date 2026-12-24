-- Dec24 retest: Preview / code lookup counted as an import, and
-- code lookup returned no token so import then failed.
-- Lookup is now read-only; view_count increments only via
-- increment_shared_link_view_count after a successful import.
CREATE OR REPLACE FUNCTION cd_private.shared_link_by_token(tok TEXT) RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE r public.shared_links%ROWTYPE;
BEGIN
  IF cd_private.current_user_id() IS NOT NULL
     AND cd_private.is_blocked(cd_private.current_user_id()) THEN RETURN NULL; END IF;
  SELECT * INTO r FROM public.shared_links
    WHERE token = tok AND (expires_at IS NULL OR expires_at > pg_catalog.now());
  IF NOT FOUND THEN RETURN NULL; END IF;
  RETURN pg_catalog.jsonb_build_object('id',r.id,'title',r.title,'data',r.data,
    'token',r.token,'share_code',r.share_code,'created_at',r.created_at,
    'include_classes',r.include_classes,'include_subjects',r.include_subjects,
    'include_teachers',r.include_teachers,'expires_at',r.expires_at,'view_count',r.view_count);
END $$;
CREATE OR REPLACE FUNCTION cd_private.shared_link_by_code(code TEXT) RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE r public.shared_links%ROWTYPE;
BEGIN
  IF cd_private.current_user_id() IS NOT NULL
     AND cd_private.is_blocked(cd_private.current_user_id()) THEN RETURN NULL; END IF;
  SELECT * INTO r FROM public.shared_links
    WHERE share_code = code AND (expires_at IS NULL OR expires_at > pg_catalog.now());
  IF NOT FOUND THEN RETURN NULL; END IF;
  RETURN pg_catalog.jsonb_build_object('id',r.id,'title',r.title,'data',r.data,
    'token',r.token,'share_code',r.share_code,'created_at',r.created_at,
    'include_classes',r.include_classes,'include_subjects',r.include_subjects,
    'include_teachers',r.include_teachers,'expires_at',r.expires_at,'view_count',r.view_count);
END $$;
-- Successful import count for non-owner recipients: direct UPDATE
-- was owner-only RLS, so recipient imports never counted.
CREATE OR REPLACE FUNCTION cd_private.increment_shared_link_import(tok TEXT) RETURNS VOID
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF cd_private.current_user_id() IS NULL THEN RETURN; END IF;
  UPDATE public.shared_links SET view_count = view_count + 1 WHERE token = tok;
END $$;
REVOKE ALL ON FUNCTION cd_private.increment_shared_link_import(TEXT) FROM PUBLIC, cd_auth;
GRANT EXECUTE ON FUNCTION cd_private.increment_shared_link_import(TEXT) TO cd_app;
-- DB trigger generated 8-char hex codes the 6-digit input cannot
-- accept; align trigger to 6-digit numeric.
CREATE OR REPLACE FUNCTION cd_private.gen_share_code() RETURNS TRIGGER
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW.share_code IS NULL THEN
    NEW.share_code := pg_catalog.lpad((pg_catalog.floor(pg_catalog.random()*900000)+100000)::int::text, 6, '0');
  END IF;
  RETURN NEW;
END $$;
