-- Stage 4 twin: holidays (School Planner parity). Owner-scoped like
-- teachers/terms; generic resource CRUD serves it, no new function.
CREATE TABLE IF NOT EXISTS public.holidays (
  id UUID PRIMARY KEY NOT NULL DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL,
  name TEXT NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  push_schedule BOOLEAN NOT NULL DEFAULT false,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT holidays_date_order CHECK (end_date >= start_date)
);
ALTER TABLE public.holidays ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.holidays FORCE ROW LEVEL SECURITY;
DO $$ BEGIN
  CREATE POLICY cd_holidays_select ON public.holidays FOR SELECT TO cd_app
    USING (cd_private.ok() AND user_id = cd_private.current_user_id());
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE POLICY cd_holidays_insert ON public.holidays FOR INSERT TO cd_app
    WITH CHECK (cd_private.ok() AND user_id = cd_private.current_user_id());
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE POLICY cd_holidays_update ON public.holidays FOR UPDATE TO cd_app
    USING (cd_private.ok() AND user_id = cd_private.current_user_id())
    WITH CHECK (cd_private.ok() AND user_id = cd_private.current_user_id());
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE POLICY cd_holidays_delete ON public.holidays FOR DELETE TO cd_app
    USING (cd_private.ok() AND user_id = cd_private.current_user_id());
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.holidays TO cd_app;
CREATE INDEX IF NOT EXISTS holidays_user_start_idx ON public.holidays (user_id, start_date);
