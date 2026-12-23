-- Study room member list read empty in the app even though the
-- member row existed: the SELECT policy contained
-- EXISTS (SELECT 1 FROM public.study_room_members m ...), a
-- self-reference that makes Postgres raise infinite recursion
-- in policy evaluation on every member-list query.
-- Route the fellow-member check through a SECURITY DEFINER
-- helper so policy evaluation does not re-enter the policy.
CREATE OR REPLACE FUNCTION cd_private.is_study_room_member(p_room_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, cd_private
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.study_room_members m
    WHERE m.room_id = p_room_id
      AND m.user_id = NULLIF(current_setting('app.user_id', true), '')::uuid
  )
$$;
GRANT EXECUTE ON FUNCTION cd_private.is_study_room_member(uuid) TO cd_app;
DROP POLICY IF EXISTS study_room_members_select ON public.study_room_members;
DROP POLICY IF EXISTS cd_study_room_members_select ON public.study_room_members;
CREATE POLICY study_room_members_select ON public.study_room_members FOR SELECT TO cd_app
  USING (cd_private.ok() AND (
    user_id = NULLIF(current_setting('app.user_id', true), '')::uuid
    OR cd_private.is_study_room_member(room_id)
    OR EXISTS (SELECT 1 FROM public.study_rooms r WHERE r.id = room_id AND r.created_by = NULLIF(current_setting('app.user_id', true), '')::uuid)
  ));
