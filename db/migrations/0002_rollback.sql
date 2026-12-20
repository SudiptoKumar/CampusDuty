-- Rollback for 0002_canonical.sql. DESTRUCTIVE: drops all 35
-- canonical tables (and their data), cd_private/cd_auth schemas,
-- enums and cd_* roles. Pre-import / synthetic use only. It does NOT
-- recreate the 0001 pilot shape; re-apply 0001 afterwards if the
-- pilot is needed. Run as migration owner, never as cd_runtime.
BEGIN;
SET LOCAL client_min_messages = warning;
DO $$ BEGIN
  IF current_user IN ('cd_app','cd_runtime','cd_auth') THEN
    RAISE EXCEPTION 'rollback must run as migration owner, not %', current_user;
  END IF;
END $$;
DROP TABLE IF EXISTS public.system_settings CASCADE;
DROP TABLE IF EXISTS public.admin_audit_logs CASCADE;
DROP TABLE IF EXISTS public.user_blocks CASCADE;
DROP TABLE IF EXISTS public.user_roles CASCADE;
DROP TABLE IF EXISTS public.import_history CASCADE;
DROP TABLE IF EXISTS public.shared_links CASCADE;
DROP TABLE IF EXISTS public.study_room_members CASCADE;
DROP TABLE IF EXISTS public.study_rooms CASCADE;
DROP TABLE IF EXISTS public.tutor_profiles CASCADE;
DROP TABLE IF EXISTS public.marketplace_listings CASCADE;
DROP TABLE IF EXISTS public.user_activity_notifications CASCADE;
DROP TABLE IF EXISTS public.user_notification_reads CASCADE;
DROP TABLE IF EXISTS public.app_notifications CASCADE;
DROP TABLE IF EXISTS public.campus_events CASCADE;
DROP TABLE IF EXISTS public.direct_messages CASCADE;
DROP TABLE IF EXISTS public.poll_votes CASCADE;
DROP TABLE IF EXISTS public.polls CASCADE;
DROP TABLE IF EXISTS public.post_bookmarks CASCADE;
DROP TABLE IF EXISTS public.post_reactions CASCADE;
DROP TABLE IF EXISTS public.post_comments CASCADE;
DROP TABLE IF EXISTS public.classroom_posts CASCADE;
DROP TABLE IF EXISTS public.notes CASCADE;
DROP TABLE IF EXISTS public.goals CASCADE;
DROP TABLE IF EXISTS public.expenses CASCADE;
DROP TABLE IF EXISTS public.achievements CASCADE;
DROP TABLE IF EXISTS public.subject_teachers CASCADE;
DROP TABLE IF EXISTS public.class_teachers CASCADE;
DROP TABLE IF EXISTS public.grades CASCADE;
DROP TABLE IF EXISTS public.attendance CASCADE;
DROP TABLE IF EXISTS public.tasks CASCADE;
DROP TABLE IF EXISTS public.classes CASCADE;
DROP TABLE IF EXISTS public.subjects CASCADE;
DROP TABLE IF EXISTS public.terms CASCADE;
DROP TABLE IF EXISTS public.teachers CASCADE;
DROP TABLE IF EXISTS public.profiles CASCADE;
DROP FUNCTION IF EXISTS public.cd_is_blocked(UUID);
DROP FUNCTION IF EXISTS public.cd_maintenance_mode();
DROP FUNCTION IF EXISTS public.cd_current_user_id();
DROP SCHEMA IF EXISTS cd_private CASCADE;
DROP SCHEMA IF EXISTS cd_auth CASCADE;
DROP TYPE IF EXISTS public.app_role CASCADE;
DROP TYPE IF EXISTS public.attendance_status CASCADE;
DROP TYPE IF EXISTS public.class_type CASCADE;
DROP TYPE IF EXISTS public.faculty_type CASCADE;
DROP TYPE IF EXISTS public.grade_type CASCADE;
DROP TYPE IF EXISTS public.grading_system CASCADE;
DROP TYPE IF EXISTS public.recurrence_type CASCADE;
DROP TYPE IF EXISTS public.submission_status CASCADE;
DROP TYPE IF EXISTS public.task_priority CASCADE;
DROP TYPE IF EXISTS public.task_type CASCADE;
REVOKE ALL ON SCHEMA public FROM cd_app, cd_runtime, cd_auth;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='cd_runtime') THEN DROP ROLE cd_runtime; END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='cd_auth') THEN DROP ROLE cd_auth; END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='cd_app') THEN DROP ROLE cd_app; END IF;
END $$;
COMMIT;
