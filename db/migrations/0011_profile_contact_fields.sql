-- Round 1 all-input fix: profile contact fields + grants.
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS department TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS university TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS phone TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS website TEXT;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cd_app') THEN
    GRANT UPDATE (department, university, phone, website) ON public.profiles TO cd_app;
  END IF;
END $$;

-- Every student can create own calendar event, join study rooms,
-- see poll vote counts and classmate public profile projection.
DROP POLICY IF EXISTS cd_campus_events_insert ON public.campus_events;
CREATE POLICY cd_campus_events_insert ON public.campus_events FOR INSERT TO cd_app
  WITH CHECK (cd_private.ok() AND created_by = cd_private.current_user_id());
DROP POLICY IF EXISTS cd_study_rooms_select ON public.study_rooms;
CREATE POLICY cd_study_rooms_select ON public.study_rooms FOR SELECT TO cd_app
  USING (cd_private.ok() AND (is_active OR created_by = cd_private.current_user_id()));
DROP POLICY IF EXISTS cd_poll_votes_select ON public.poll_votes;
CREATE POLICY cd_poll_votes_select ON public.poll_votes FOR SELECT TO cd_app
  USING (cd_private.ok());
DROP POLICY IF EXISTS cd_profiles_select ON public.profiles;
CREATE POLICY cd_profiles_select ON public.profiles FOR SELECT TO cd_app
  USING (cd_private.ok() AND NOT is_soft_deleted);
