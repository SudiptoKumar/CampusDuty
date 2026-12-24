-- Phase 2 planner forms: category, duration, color, remind offset.
-- Existing RLS owner policies on public.tasks cover new columns.
ALTER TABLE public.tasks ADD COLUMN IF NOT EXISTS category TEXT;
ALTER TABLE public.tasks ADD COLUMN IF NOT EXISTS duration_minutes INTEGER;
ALTER TABLE public.tasks ADD COLUMN IF NOT EXISTS color TEXT;
ALTER TABLE public.tasks ADD COLUMN IF NOT EXISTS remind_minutes INTEGER;
DO $$ BEGIN
  ALTER TABLE public.tasks ADD CONSTRAINT tasks_duration_minutes_range
    CHECK (duration_minutes IS NULL OR (duration_minutes >= 1 AND duration_minutes <= 10080));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE public.tasks ADD CONSTRAINT tasks_remind_minutes_range
    CHECK (remind_minutes IS NULL OR (remind_minutes >= 0 AND remind_minutes <= 43200));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE public.tasks ADD CONSTRAINT tasks_color_hex
    CHECK (color IS NULL OR color ~ '^#[0-9A-Fa-f]{6}$');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
GRANT UPDATE (category, duration_minutes, color, remind_minutes) ON public.tasks TO cd_app;
