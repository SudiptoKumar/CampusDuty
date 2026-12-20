-- Campus Duty Stage 1.1 pilot schema for Neon PostgreSQL.
-- Executable pilot ONLY: profiles, subjects, tasks (gate-narrowed).
-- All other 32 source tables are documented plan in
-- docs/schema-reconciliation.md, NOT created here.
-- Removed duplicates: semesters (terms is canonical), timetables
-- (classes is canonical), departments, enrollments, announcements
-- (not a source table), audit_logs as new table (source name
-- admin_audit_logs kept in plan).
-- NOT applied to any live database. Stage 1.2 role architecture (G02):
-- * Migration owner: the role that runs this file via DIRECT_URL
--   (direct, non-pooled). It owns every table/function below.
-- * cd_app: NOLOGIN permission bundle, restricted grants only.
-- * cd_runtime: LOGIN, INHERITs cd_app, NO ownership, NO admin,
--   NO CREATEDB/CREATEROLE/REPLICATION, NOBYPASSRLS. Created here
--   WITHOUT a password; Karn sets the password in the Neon console
--   (never in Git/chat), then DATABASE_URL = cd_runtime POOLED url.
-- DIRECT_URL must never be given to the API runtime.
-- user_id = Supabase Auth UUID (hybrid phase, no auth.users FK).

CREATE EXTENSION IF NOT EXISTS pgcrypto;

DO $$ BEGIN
  CREATE TYPE grading_system AS ENUM ('numeric_10','numeric_20','numeric_100','letter');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE TYPE faculty_type AS ENUM ('Agriculture','CSE','FBA','Fisheries','ESDM','NFS','LLA');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE TYPE task_type AS ENUM ('homework','exam','assignment','reminder');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE TYPE task_priority AS ENUM ('low','medium','high');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE TYPE submission_status AS ENUM ('pending','submitted','graded');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Restricted roles: no ownership, no BYPASSRLS, no DDL, no admin.
DO $$ BEGIN
  CREATE ROLE cd_app NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE
    NOREPLICATION NOBYPASSRLS INHERIT;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
ALTER ROLE cd_app NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE
  NOREPLICATION NOBYPASSRLS INHERIT;
DO $$ BEGIN
  CREATE ROLE cd_runtime LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE
    NOREPLICATION NOBYPASSRLS INHERIT;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
ALTER ROLE cd_runtime LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE
  NOREPLICATION NOBYPASSRLS INHERIT;
GRANT cd_app TO cd_runtime;
-- Runtime must not create objects in public or own anything.
REVOKE CREATE ON SCHEMA public FROM PUBLIC, cd_app, cd_runtime;

CREATE TABLE IF NOT EXISTS profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL UNIQUE,
  name TEXT NOT NULL DEFAULT 'Student',
  avatar_url TEXT,
  primary_color TEXT NOT NULL DEFAULT '#5F6AF7'
    CHECK (primary_color ~ '^#[0-9A-Fa-f]{6}$'),
  theme TEXT NOT NULL DEFAULT 'dark',
  start_of_week INTEGER NOT NULL DEFAULT 1 CHECK (start_of_week IN (0,1)),
  grading_system grading_system NOT NULL DEFAULT 'numeric_100',
  default_class_duration INTEGER NOT NULL DEFAULT 90,
  show_weekends BOOLEAN NOT NULL DEFAULT false,
  class_alert_minutes INTEGER NOT NULL DEFAULT 5,
  last_visit_date DATE DEFAULT CURRENT_DATE,
  visit_streak INTEGER NOT NULL DEFAULT 0,
  total_visits INTEGER NOT NULL DEFAULT 0,
  email TEXT, username TEXT, bio TEXT, headline TEXT, location TEXT,
  blood_group TEXT, class_id TEXT, reg_number TEXT,
  faculty faculty_type, semester INTEGER CHECK (semester >= 1 AND semester <= 8),
  skills JSONB, social_links JSONB,
  show_achievements BOOLEAN NOT NULL DEFAULT true,
  show_bio BOOLEAN NOT NULL DEFAULT true,
  show_blood_group BOOLEAN NOT NULL DEFAULT false,
  show_class_id BOOLEAN NOT NULL DEFAULT false,
  show_email BOOLEAN NOT NULL DEFAULT false,
  show_faculty BOOLEAN NOT NULL DEFAULT true,
  show_headline BOOLEAN NOT NULL DEFAULT true,
  show_location BOOLEAN NOT NULL DEFAULT false,
  show_reg_number BOOLEAN NOT NULL DEFAULT false,
  show_semester BOOLEAN NOT NULL DEFAULT true,
  show_skills BOOLEAN NOT NULL DEFAULT true,
  show_social_links BOOLEAN NOT NULL DEFAULT true,
  show_stats BOOLEAN NOT NULL DEFAULT true,
  profile_setup_completed BOOLEAN NOT NULL DEFAULT false,
  is_shadow_banned BOOLEAN NOT NULL DEFAULT false,
  is_soft_deleted BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS subjects (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL,
  name TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT '#5F6AF7',
  room TEXT,
  -- FK to teachers(id) ON DELETE SET NULL added when teachers migrates;
  -- pilot keeps the UUID column so imported values are preserved.
  teacher_id UUID,
  icon TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL,
  subject_id UUID REFERENCES subjects(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  due_date DATE NOT NULL,
  due_time TIME,
  type task_type NOT NULL DEFAULT 'homework',
  priority task_priority NOT NULL DEFAULT 'medium',
  is_completed BOOLEAN NOT NULL DEFAULT false,
  notes TEXT,
  subtasks JSONB NOT NULL DEFAULT '[]'::jsonb,
  attachments JSONB NOT NULL DEFAULT '[]'::jsonb,
  recurrence_rule TEXT,
  submission_status submission_status DEFAULT 'pending',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_subjects_user ON subjects (user_id);
CREATE INDEX IF NOT EXISTS idx_tasks_user_due ON tasks (user_id, due_date);

-- Blocked-enforcement dependencies (G06). Managed by migration owner /
-- future admin API only: cd_app gets NO direct grants on these tables;
-- cd_is_blocked() (SECURITY DEFINER, owner-run) is the only read path.
CREATE TABLE IF NOT EXISTS user_blocks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL UNIQUE,
  reason TEXT,
  blocked_by UUID,
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS system_settings (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO system_settings (key, value)
VALUES ('maintenance_mode', '{"enabled": false}'::jsonb)
ON CONFLICT (key) DO NOTHING;
ALTER TABLE user_blocks ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_blocks FORCE ROW LEVEL SECURITY;
ALTER TABLE system_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE system_settings FORCE ROW LEVEL SECURITY;
REVOKE ALL ON user_blocks, system_settings FROM PUBLIC, cd_app, cd_runtime;

-- Transaction-local identity. API must, in ONE transaction:
--   SELECT set_config('app.user_id', $verifiedUuid, true);
--   ...queries...
-- Missing/empty identity -> NULL -> every policy denies.
CREATE OR REPLACE FUNCTION cd_current_user_id() RETURNS UUID
LANGUAGE sql STABLE AS $$
  SELECT NULLIF(current_setting('app.user_id', true), '')::uuid
$$;

CREATE OR REPLACE FUNCTION cd_is_blocked(uid UUID) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM profiles p WHERE p.user_id = uid
      AND (p.is_shadow_banned OR p.is_soft_deleted))
    OR EXISTS (SELECT 1 FROM user_blocks b WHERE b.user_id = uid
      AND (b.expires_at IS NULL OR b.expires_at > now()))
$$;
CREATE OR REPLACE FUNCTION cd_maintenance_mode() RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE((SELECT (value ->> 'enabled')::boolean
    FROM system_settings WHERE key = 'maintenance_mode'), false)
$$;
REVOKE ALL ON FUNCTION cd_is_blocked(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION cd_maintenance_mode() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cd_is_blocked(UUID) TO cd_app;
GRANT EXECUTE ON FUNCTION cd_maintenance_mode() TO cd_app;
GRANT EXECUTE ON FUNCTION cd_current_user_id() TO cd_app;

ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE profiles FORCE ROW LEVEL SECURITY;
ALTER TABLE subjects ENABLE ROW LEVEL SECURITY;
ALTER TABLE subjects FORCE ROW LEVEL SECURITY;
ALTER TABLE tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE tasks FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS cd_profiles_own ON profiles;
CREATE POLICY cd_profiles_own ON profiles TO cd_app
  USING (user_id = cd_current_user_id())
  WITH CHECK (user_id = cd_current_user_id());

DROP POLICY IF EXISTS cd_subjects_own ON subjects;
CREATE POLICY cd_subjects_own ON subjects TO cd_app
  USING (user_id = cd_current_user_id()
         AND NOT cd_is_blocked(cd_current_user_id()))
  WITH CHECK (user_id = cd_current_user_id()
         AND NOT cd_is_blocked(cd_current_user_id()));

DROP POLICY IF EXISTS cd_tasks_own ON tasks;
CREATE POLICY cd_tasks_own ON tasks TO cd_app
  USING (user_id = cd_current_user_id()
         AND NOT cd_is_blocked(cd_current_user_id()))
  WITH CHECK (user_id = cd_current_user_id()
         AND NOT cd_is_blocked(cd_current_user_id())
         AND (subject_id IS NULL OR EXISTS (
           SELECT 1 FROM subjects s
           WHERE s.id = subject_id AND s.user_id = cd_current_user_id())));

REVOKE ALL ON profiles, subjects, tasks FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE, DELETE ON profiles, subjects, tasks TO cd_app;
GRANT USAGE ON SCHEMA public TO cd_app;
