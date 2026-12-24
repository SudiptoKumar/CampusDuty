-- Offline queue replay safety: one stored response per user + key.
CREATE TABLE IF NOT EXISTS public.idempotency_keys (
  user_id UUID NOT NULL,
  idempotency_key TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  response JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, idempotency_key)
);
ALTER TABLE public.idempotency_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.idempotency_keys FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS cd_idempotency_own ON public.idempotency_keys;
CREATE POLICY cd_idempotency_own ON public.idempotency_keys
  FOR ALL TO cd_app
  USING (cd_private.ok() AND user_id = cd_private.current_user_id())
  WITH CHECK (cd_private.ok() AND user_id = cd_private.current_user_id());
REVOKE ALL ON public.idempotency_keys FROM PUBLIC, cd_app, cd_runtime, cd_auth;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.idempotency_keys TO cd_app;
