-- Study room members: fellow members can see the member list of a
-- room they belong to, and a student can join a room themselves
-- (invite-code join). Previously select was own-row/creator only
-- (member list came back empty for joiners) and insert was
-- creator-only (join always failed RLS).
DROP POLICY IF EXISTS cd_study_room_members_select ON public.study_room_members;
CREATE POLICY cd_study_room_members_select ON public.study_room_members FOR SELECT TO cd_app
  USING (cd_private.ok() AND (
    user_id = cd_private.current_user_id()
    OR EXISTS (SELECT 1 FROM public.study_rooms x WHERE x.id = room_id AND x.created_by = cd_private.current_user_id())
    OR EXISTS (SELECT 1 FROM public.study_room_members m WHERE m.room_id = study_room_members.room_id AND m.user_id = cd_private.current_user_id())
  ));
DROP POLICY IF EXISTS cd_study_room_members_insert ON public.study_room_members;
CREATE POLICY cd_study_room_members_insert ON public.study_room_members FOR INSERT TO cd_app
  WITH CHECK (cd_private.ok() AND user_id = cd_private.current_user_id());
