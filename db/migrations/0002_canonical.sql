-- Campus Duty Stage 1.7 canonical schema + RLS (local only).
-- All 35 public tables from docs/evidence/stage-1-6-recovery.md;
-- columns/counts from src/integrations/supabase/types.ts via
-- docs/schema-reconciliation.md. Name kept: admin_audit_logs
-- (recovery doc authoritative; reconciliation audit_logs rename NOT
-- applied). NOT applied to Neon/Preview/Production. No real data.
-- Replay: idempotent. Safe on a fresh database AND after
-- 0001_stage1_foundation.sql (pilot profiles/subjects/tasks/
-- user_blocks/system_settings are upgraded in place: is_active +
-- blocked_by NOT NULL on user_blocks, its pilot UNIQUE(user_id) is
-- dropped -- history rows allowed -- updated_by added to
-- system_settings, pilot policies replaced). Running this file twice
-- is a no-op the second time (IF NOT EXISTS / DROP POLICY IF EXISTS /
-- constraint-existence guards). Rollback: 0002_rollback.sql
-- (destructive, pre-import only; does not recreate the pilot shape).
-- Defaults for insert-optional non-null columns are inferred from
-- types.ts optionality + pilot DDL where known; exact source DDL
-- defaults NOT VERIFIED (dump not opened). Identity: API sets
-- transaction-local app.user_id from the verified session only.
-- Roles: cd_app NOLOGIN bundle; cd_runtime LOGIN inherits cd_app;
-- cd_auth LOGIN for the isolated cd_auth (Better Auth) schema only.
-- No runtime/auth role owns public tables or has BYPASSRLS.
-- Passwords are set out-of-band, never in this file.

BEGIN;
SET LOCAL client_min_messages = warning;
DO $$ BEGIN
  IF current_user IN ('cd_app','cd_runtime','cd_auth') THEN
    RAISE EXCEPTION '0002 must run as migration owner, not %', current_user;
  END IF;
END $$;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

DO $$ BEGIN CREATE TYPE public.app_role AS ENUM ('student','cr','admin','super_admin'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE public.attendance_status AS ENUM ('present','absent','tardy','left_early'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE public.class_type AS ENUM ('lecture','lab','seminar','tutorial'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE public.faculty_type AS ENUM ('Agriculture','CSE','FBA','Fisheries','ESDM','NFS','LLA'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE public.grade_type AS ENUM ('written','oral','project','participation'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE public.grading_system AS ENUM ('numeric_10','numeric_20','numeric_100','letter'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE public.recurrence_type AS ENUM ('weekly','biweekly','custom'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE public.submission_status AS ENUM ('pending','submitted','graded'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE public.task_priority AS ENUM ('low','medium','high'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE public.task_type AS ENUM ('homework','exam','assignment','reminder'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Roles (no ownership, no BYPASSRLS, no admin flags)
DO $$ BEGIN CREATE ROLE cd_app NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS INHERIT;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE ROLE cd_runtime LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS INHERIT;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE ROLE cd_auth LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS INHERIT;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
ALTER ROLE cd_app NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS INHERIT;
ALTER ROLE cd_runtime LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS INHERIT;
ALTER ROLE cd_auth LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS INHERIT;
GRANT cd_app TO cd_runtime;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.roleid
    JOIN pg_roles u ON u.oid=m.member WHERE r.rolname='cd_app' AND u.rolname='cd_auth')
  THEN REVOKE cd_app FROM cd_auth; END IF;
END $$;
CREATE SCHEMA IF NOT EXISTS cd_private;
CREATE SCHEMA IF NOT EXISTS cd_auth;
REVOKE ALL ON SCHEMA cd_private FROM PUBLIC;
REVOKE ALL ON SCHEMA cd_auth FROM PUBLIC, cd_app, cd_runtime;
GRANT USAGE ON SCHEMA cd_private TO cd_app;
GRANT USAGE, CREATE ON SCHEMA cd_auth TO cd_auth;
-- cd_auth gets no public-schema usage at all (Stage 1.9 isolation):
-- revoke the default PUBLIC usage too, cd_app keeps explicit usage.
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO cd_app;
REVOKE ALL ON SCHEMA public FROM cd_auth;
REVOKE CREATE ON SCHEMA public FROM PUBLIC, cd_app, cd_runtime, cd_auth;

CREATE TABLE IF NOT EXISTS public.profiles (
  avatar_url TEXT,
  bio TEXT,
  blood_group TEXT,
  class_alert_minutes INTEGER NOT NULL DEFAULT 5,
  class_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  default_class_duration INTEGER NOT NULL DEFAULT 90,
  email TEXT,
  faculty faculty_type,
  grading_system grading_system NOT NULL DEFAULT 'numeric_100',
  headline TEXT,
  id UUID PRIMARY KEY NOT NULL DEFAULT gen_random_uuid(),
  is_shadow_banned BOOLEAN NOT NULL DEFAULT false,
  is_soft_deleted BOOLEAN NOT NULL DEFAULT false,
  last_visit_date DATE DEFAULT CURRENT_DATE,
  location TEXT,
  name TEXT NOT NULL DEFAULT 'Student',
  primary_color TEXT NOT NULL DEFAULT '#5F6AF7',
  profile_setup_completed BOOLEAN NOT NULL DEFAULT false,
  reg_number TEXT,
  semester INTEGER,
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
  show_weekends BOOLEAN NOT NULL DEFAULT false,
  skills JSONB,
  social_links JSONB,
  start_of_week INTEGER NOT NULL DEFAULT 1,
  theme TEXT NOT NULL DEFAULT 'dark',
  total_visits INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  user_id UUID NOT NULL,
  username TEXT,
  visit_streak INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS public.teachers (
  address TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  email TEXT,
  first_name TEXT NOT NULL,
  id UUID PRIMARY KEY NOT NULL DEFAULT gen_random_uuid(),
  last_name TEXT NOT NULL,
  office_hours TEXT,
  phone TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  user_id UUID NOT NULL,
  website TEXT
);
CREATE TABLE IF NOT EXISTS public.terms (
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  end_date DATE NOT NULL,
  id UUID PRIMARY KEY NOT NULL DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  start_date DATE NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  user_id UUID NOT NULL
);
CREATE TABLE IF NOT EXISTS public.subjects (
  color TEXT NOT NULL DEFAULT '#5F6AF7',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  icon TEXT,
  id UUID PRIMARY KEY NOT NULL DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  room TEXT,
  teacher_id UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  user_id UUID NOT NULL
);
CREATE TABLE IF NOT EXISTS public.classes (
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  day INTEGER NOT NULL,
  end_time TIME NOT NULL,
  id UUID PRIMARY KEY NOT NULL DEFAULT gen_random_uuid(),
  notes TEXT,
  recurrence recurrence_type NOT NULL DEFAULT 'weekly',
  room TEXT,
  start_time TIME NOT NULL,
  subject_id UUID NOT NULL,
  type class_type NOT NULL DEFAULT 'lecture',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  user_id UUID NOT NULL
);
CREATE TABLE IF NOT EXISTS public.tasks (
  attachments JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  due_date DATE NOT NULL,
  due_time TIME,
  id UUID PRIMARY KEY NOT NULL DEFAULT gen_random_uuid(),
  is_completed BOOLEAN NOT NULL DEFAULT false,
  notes TEXT,
  priority task_priority NOT NULL DEFAULT 'medium',
  recurrence_rule TEXT,
  subject_id UUID,
  submission_status submission_status DEFAULT 'pending',
  subtasks JSONB NOT NULL DEFAULT '[]'::jsonb,
  title TEXT NOT NULL,
  type task_type NOT NULL DEFAULT 'homework',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  user_id UUID NOT NULL
);
CREATE TABLE IF NOT EXISTS public.attendance (
  class_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  date DATE NOT NULL,
  excused BOOLEAN NOT NULL DEFAULT false,
  id UUID PRIMARY KEY NOT NULL DEFAULT gen_random_uuid(),
  notes TEXT,
  status attendance_status NOT NULL DEFAULT 'present',
  subject_id UUID NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  user_id UUID NOT NULL
);
CREATE TABLE IF NOT EXISTS public.grades (
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  date DATE NOT NULL,
  id UUID PRIMARY KEY NOT NULL DEFAULT gen_random_uuid(),
  max_score NUMERIC NOT NULL DEFAULT 100,
  notes TEXT,
  subject_id UUID NOT NULL,
  term_id UUID NOT NULL,
  type grade_type NOT NULL DEFAULT 'written',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  user_id UUID NOT NULL,
  value NUMERIC NOT NULL,
  weight NUMERIC NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS public.class_teachers (
  class_id UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  id UUID PRIMARY KEY NOT NULL DEFAULT gen_random_uuid(),
  teacher_id UUID NOT NULL,
  user_id UUID NOT NULL
);
CREATE TABLE IF NOT EXISTS public.subject_teachers (
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  id UUID PRIMARY KEY NOT NULL DEFAULT gen_random_uuid(),
  subject_id UUID NOT NULL,
  teacher_id UUID NOT NULL,
  user_id UUID NOT NULL
);
CREATE TABLE IF NOT EXISTS public.achievements (
  achievement_key TEXT NOT NULL,
  id UUID PRIMARY KEY NOT NULL DEFAULT gen_random_uuid(),
  unlocked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  user_id UUID NOT NULL
);
CREATE TABLE IF NOT EXISTS public.expenses (
  amount NUMERIC NOT NULL,
  category TEXT NOT NULL DEFAULT 'general',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  description TEXT,
  expense_date DATE NOT NULL DEFAULT CURRENT_DATE,
  id UUID PRIMARY KEY NOT NULL DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL
);
CREATE TABLE IF NOT EXISTS public.goals (
  color TEXT NOT NULL DEFAULT '#5F6AF7',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  current NUMERIC NOT NULL DEFAULT 0,
  id UUID PRIMARY KEY NOT NULL DEFAULT gen_random_uuid(),
  is_completed BOOLEAN NOT NULL DEFAULT false,
  target NUMERIC NOT NULL DEFAULT 0,
  title TEXT NOT NULL,
  unit TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  user_id UUID NOT NULL
);
CREATE TABLE IF NOT EXISTS public.notes (
  category TEXT,
  color TEXT NOT NULL DEFAULT '#5F6AF7',
  content TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  id UUID PRIMARY KEY NOT NULL DEFAULT gen_random_uuid(),
  is_pinned BOOLEAN NOT NULL DEFAULT false,
  title TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  user_id UUID NOT NULL
);
CREATE TABLE IF NOT EXISTS public.classroom_posts (
  attachments JSONB NOT NULL DEFAULT '[]'::jsonb,
  content TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  faculty faculty_type,
  id UUID PRIMARY KEY NOT NULL DEFAULT gen_random_uuid(),
  is_pinned BOOLEAN NOT NULL DEFAULT false,
  is_published BOOLEAN NOT NULL DEFAULT true,
  scheduled_at TIMESTAMPTZ,
  semester INTEGER,
  share_slug TEXT,
  tags TEXT[] NOT NULL DEFAULT '{}'::text[],
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  user_id UUID NOT NULL,
  visibility TEXT NOT NULL DEFAULT 'everyone'
);
CREATE TABLE IF NOT EXISTS public.post_comments (
  content TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  id UUID PRIMARY KEY NOT NULL DEFAULT gen_random_uuid(),
  parent_id UUID,
  post_id UUID NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  user_id UUID NOT NULL
);
CREATE TABLE IF NOT EXISTS public.post_reactions (
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  emoji TEXT NOT NULL,
  id UUID PRIMARY KEY NOT NULL DEFAULT gen_random_uuid(),
  post_id UUID NOT NULL,
  user_id UUID NOT NULL
);
CREATE TABLE IF NOT EXISTS public.post_bookmarks (
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  id UUID PRIMARY KEY NOT NULL DEFAULT gen_random_uuid(),
  post_id UUID NOT NULL,
  user_id UUID NOT NULL
);
CREATE TABLE IF NOT EXISTS public.polls (
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  id UUID PRIMARY KEY NOT NULL DEFAULT gen_random_uuid(),
  options JSONB NOT NULL DEFAULT '[]'::jsonb,
  question TEXT NOT NULL,
  share_code TEXT,
  user_id UUID NOT NULL
);
CREATE TABLE IF NOT EXISTS public.poll_votes (
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  id UUID PRIMARY KEY NOT NULL DEFAULT gen_random_uuid(),
  option_index INTEGER NOT NULL,
  poll_id UUID NOT NULL,
  voter_id UUID NOT NULL
);
CREATE TABLE IF NOT EXISTS public.direct_messages (
  content TEXT NOT NULL,
  context_id UUID,
  context_type TEXT NOT NULL DEFAULT 'general',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  id UUID PRIMARY KEY NOT NULL DEFAULT gen_random_uuid(),
  is_read BOOLEAN NOT NULL DEFAULT false,
  receiver_id UUID NOT NULL,
  sender_id UUID NOT NULL
);
CREATE TABLE IF NOT EXISTS public.campus_events (
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID NOT NULL,
  description TEXT,
  end_time TIME,
  event_date DATE NOT NULL,
  event_type TEXT NOT NULL DEFAULT 'general',
  faculty TEXT,
  id UUID PRIMARY KEY NOT NULL DEFAULT gen_random_uuid(),
  is_global BOOLEAN NOT NULL DEFAULT false,
  location TEXT,
  start_time TIME,
  title TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.app_notifications (
  content TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID,
  id UUID PRIMARY KEY NOT NULL DEFAULT gen_random_uuid(),
  is_active BOOLEAN NOT NULL DEFAULT true,
  title TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'info'
);
CREATE TABLE IF NOT EXISTS public.user_notification_reads (
  id UUID PRIMARY KEY NOT NULL DEFAULT gen_random_uuid(),
  notification_id UUID NOT NULL,
  read_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  user_id UUID NOT NULL
);
CREATE TABLE IF NOT EXISTS public.user_activity_notifications (
  actor_id UUID NOT NULL,
  content TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  id UUID PRIMARY KEY NOT NULL DEFAULT gen_random_uuid(),
  is_read BOOLEAN NOT NULL DEFAULT false,
  reference_id UUID,
  type TEXT NOT NULL,
  user_id UUID NOT NULL
);
CREATE TABLE IF NOT EXISTS public.marketplace_listings (
  category TEXT NOT NULL DEFAULT 'general',
  condition TEXT NOT NULL DEFAULT 'used',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  description TEXT,
  id UUID PRIMARY KEY NOT NULL DEFAULT gen_random_uuid(),
  image_urls TEXT[],
  price NUMERIC NOT NULL DEFAULT 0,
  seller_faculty TEXT,
  seller_name TEXT,
  seller_semester INTEGER,
  seller_username TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  title TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  user_id UUID NOT NULL
);
CREATE TABLE IF NOT EXISTS public.tutor_profiles (
  availability TEXT,
  bio TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  id UUID PRIMARY KEY NOT NULL DEFAULT gen_random_uuid(),
  is_active BOOLEAN NOT NULL DEFAULT true,
  rate TEXT,
  subjects TEXT[],
  tutor_faculty TEXT,
  tutor_name TEXT,
  tutor_semester INTEGER,
  tutor_username TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  user_id UUID NOT NULL
);
CREATE TABLE IF NOT EXISTS public.study_rooms (
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID NOT NULL,
  id UUID PRIMARY KEY NOT NULL DEFAULT gen_random_uuid(),
  invite_code TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  max_members INTEGER NOT NULL DEFAULT 10,
  name TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  video_link TEXT
);
CREATE TABLE IF NOT EXISTS public.study_room_members (
  id UUID PRIMARY KEY NOT NULL DEFAULT gen_random_uuid(),
  joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  room_id UUID NOT NULL,
  user_id UUID NOT NULL
);
CREATE TABLE IF NOT EXISTS public.shared_links (
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  expires_at TIMESTAMPTZ,
  id UUID PRIMARY KEY NOT NULL DEFAULT gen_random_uuid(),
  include_classes BOOLEAN NOT NULL DEFAULT true,
  include_subjects BOOLEAN NOT NULL DEFAULT true,
  include_teachers BOOLEAN NOT NULL DEFAULT true,
  share_code TEXT,
  title TEXT NOT NULL DEFAULT 'Shared',
  token TEXT NOT NULL DEFAULT gen_random_uuid()::text,
  user_id UUID NOT NULL,
  view_count INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS public.import_history (
  id UUID PRIMARY KEY NOT NULL DEFAULT gen_random_uuid(),
  imported_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  shared_link_id UUID NOT NULL,
  user_id UUID NOT NULL
);
CREATE TABLE IF NOT EXISTS public.user_roles (
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  id UUID PRIMARY KEY NOT NULL DEFAULT gen_random_uuid(),
  role app_role NOT NULL DEFAULT 'student',
  user_id UUID NOT NULL
);
CREATE TABLE IF NOT EXISTS public.user_blocks (
  blocked_by UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ,
  id UUID PRIMARY KEY NOT NULL DEFAULT gen_random_uuid(),
  is_active BOOLEAN NOT NULL DEFAULT true,
  reason TEXT,
  user_id UUID NOT NULL
);
CREATE TABLE IF NOT EXISTS public.admin_audit_logs (
  action TEXT NOT NULL,
  admin_id UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  details JSONB,
  id UUID PRIMARY KEY NOT NULL DEFAULT gen_random_uuid(),
  reason TEXT,
  target_id TEXT,
  target_type TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS public.system_settings (
  key TEXT PRIMARY KEY,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by UUID,
  value JSONB NOT NULL DEFAULT '{"enabled": false}'::jsonb
);

-- Upgrade path from 0001 pilot: add any missing columns (no-op fresh).
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS avatar_url TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS bio TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS blood_group TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS class_alert_minutes INTEGER DEFAULT 5;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS class_id TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT now();
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS default_class_duration INTEGER DEFAULT 90;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS email TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS faculty faculty_type;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS grading_system grading_system DEFAULT 'numeric_100';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS headline TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS is_shadow_banned BOOLEAN DEFAULT false;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS is_soft_deleted BOOLEAN DEFAULT false;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS last_visit_date DATE DEFAULT CURRENT_DATE;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS location TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS name TEXT DEFAULT 'Student';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS primary_color TEXT DEFAULT '#5F6AF7';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS profile_setup_completed BOOLEAN DEFAULT false;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS reg_number TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS semester INTEGER;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS show_achievements BOOLEAN DEFAULT true;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS show_bio BOOLEAN DEFAULT true;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS show_blood_group BOOLEAN DEFAULT false;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS show_class_id BOOLEAN DEFAULT false;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS show_email BOOLEAN DEFAULT false;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS show_faculty BOOLEAN DEFAULT true;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS show_headline BOOLEAN DEFAULT true;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS show_location BOOLEAN DEFAULT false;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS show_reg_number BOOLEAN DEFAULT false;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS show_semester BOOLEAN DEFAULT true;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS show_skills BOOLEAN DEFAULT true;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS show_social_links BOOLEAN DEFAULT true;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS show_stats BOOLEAN DEFAULT true;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS show_weekends BOOLEAN DEFAULT false;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS skills JSONB;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS social_links JSONB;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS start_of_week INTEGER DEFAULT 1;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS theme TEXT DEFAULT 'dark';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS total_visits INTEGER DEFAULT 0;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT now();
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS user_id UUID;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS username TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS visit_streak INTEGER DEFAULT 0;
ALTER TABLE public.teachers ADD COLUMN IF NOT EXISTS address TEXT;
ALTER TABLE public.teachers ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT now();
ALTER TABLE public.teachers ADD COLUMN IF NOT EXISTS email TEXT;
ALTER TABLE public.teachers ADD COLUMN IF NOT EXISTS first_name TEXT;
ALTER TABLE public.teachers ADD COLUMN IF NOT EXISTS last_name TEXT;
ALTER TABLE public.teachers ADD COLUMN IF NOT EXISTS office_hours TEXT;
ALTER TABLE public.teachers ADD COLUMN IF NOT EXISTS phone TEXT;
ALTER TABLE public.teachers ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT now();
ALTER TABLE public.teachers ADD COLUMN IF NOT EXISTS user_id UUID;
ALTER TABLE public.teachers ADD COLUMN IF NOT EXISTS website TEXT;
ALTER TABLE public.terms ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT now();
ALTER TABLE public.terms ADD COLUMN IF NOT EXISTS end_date DATE;
ALTER TABLE public.terms ADD COLUMN IF NOT EXISTS name TEXT;
ALTER TABLE public.terms ADD COLUMN IF NOT EXISTS start_date DATE;
ALTER TABLE public.terms ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT now();
ALTER TABLE public.terms ADD COLUMN IF NOT EXISTS user_id UUID;
ALTER TABLE public.subjects ADD COLUMN IF NOT EXISTS color TEXT DEFAULT '#5F6AF7';
ALTER TABLE public.subjects ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT now();
ALTER TABLE public.subjects ADD COLUMN IF NOT EXISTS icon TEXT;
ALTER TABLE public.subjects ADD COLUMN IF NOT EXISTS name TEXT;
ALTER TABLE public.subjects ADD COLUMN IF NOT EXISTS room TEXT;
ALTER TABLE public.subjects ADD COLUMN IF NOT EXISTS teacher_id UUID;
ALTER TABLE public.subjects ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT now();
ALTER TABLE public.subjects ADD COLUMN IF NOT EXISTS user_id UUID;
ALTER TABLE public.classes ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT now();
ALTER TABLE public.classes ADD COLUMN IF NOT EXISTS day INTEGER;
ALTER TABLE public.classes ADD COLUMN IF NOT EXISTS end_time TIME;
ALTER TABLE public.classes ADD COLUMN IF NOT EXISTS notes TEXT;
ALTER TABLE public.classes ADD COLUMN IF NOT EXISTS recurrence recurrence_type DEFAULT 'weekly';
ALTER TABLE public.classes ADD COLUMN IF NOT EXISTS room TEXT;
ALTER TABLE public.classes ADD COLUMN IF NOT EXISTS start_time TIME;
ALTER TABLE public.classes ADD COLUMN IF NOT EXISTS subject_id UUID;
ALTER TABLE public.classes ADD COLUMN IF NOT EXISTS type class_type DEFAULT 'lecture';
ALTER TABLE public.classes ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT now();
ALTER TABLE public.classes ADD COLUMN IF NOT EXISTS user_id UUID;
ALTER TABLE public.tasks ADD COLUMN IF NOT EXISTS attachments JSONB DEFAULT '[]'::jsonb;
ALTER TABLE public.tasks ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT now();
ALTER TABLE public.tasks ADD COLUMN IF NOT EXISTS due_date DATE;
ALTER TABLE public.tasks ADD COLUMN IF NOT EXISTS due_time TIME;
ALTER TABLE public.tasks ADD COLUMN IF NOT EXISTS is_completed BOOLEAN DEFAULT false;
ALTER TABLE public.tasks ADD COLUMN IF NOT EXISTS notes TEXT;
ALTER TABLE public.tasks ADD COLUMN IF NOT EXISTS priority task_priority DEFAULT 'medium';
ALTER TABLE public.tasks ADD COLUMN IF NOT EXISTS recurrence_rule TEXT;
ALTER TABLE public.tasks ADD COLUMN IF NOT EXISTS subject_id UUID;
ALTER TABLE public.tasks ADD COLUMN IF NOT EXISTS submission_status submission_status DEFAULT 'pending';
ALTER TABLE public.tasks ADD COLUMN IF NOT EXISTS subtasks JSONB DEFAULT '[]'::jsonb;
ALTER TABLE public.tasks ADD COLUMN IF NOT EXISTS title TEXT;
ALTER TABLE public.tasks ADD COLUMN IF NOT EXISTS type task_type DEFAULT 'homework';
ALTER TABLE public.tasks ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT now();
ALTER TABLE public.tasks ADD COLUMN IF NOT EXISTS user_id UUID;
ALTER TABLE public.attendance ADD COLUMN IF NOT EXISTS class_id UUID;
ALTER TABLE public.attendance ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT now();
ALTER TABLE public.attendance ADD COLUMN IF NOT EXISTS date DATE;
ALTER TABLE public.attendance ADD COLUMN IF NOT EXISTS excused BOOLEAN DEFAULT false;
ALTER TABLE public.attendance ADD COLUMN IF NOT EXISTS notes TEXT;
ALTER TABLE public.attendance ADD COLUMN IF NOT EXISTS status attendance_status DEFAULT 'present';
ALTER TABLE public.attendance ADD COLUMN IF NOT EXISTS subject_id UUID;
ALTER TABLE public.attendance ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT now();
ALTER TABLE public.attendance ADD COLUMN IF NOT EXISTS user_id UUID;
ALTER TABLE public.grades ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT now();
ALTER TABLE public.grades ADD COLUMN IF NOT EXISTS date DATE;
ALTER TABLE public.grades ADD COLUMN IF NOT EXISTS max_score NUMERIC DEFAULT 100;
ALTER TABLE public.grades ADD COLUMN IF NOT EXISTS notes TEXT;
ALTER TABLE public.grades ADD COLUMN IF NOT EXISTS subject_id UUID;
ALTER TABLE public.grades ADD COLUMN IF NOT EXISTS term_id UUID;
ALTER TABLE public.grades ADD COLUMN IF NOT EXISTS type grade_type DEFAULT 'written';
ALTER TABLE public.grades ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT now();
ALTER TABLE public.grades ADD COLUMN IF NOT EXISTS user_id UUID;
ALTER TABLE public.grades ADD COLUMN IF NOT EXISTS value NUMERIC;
ALTER TABLE public.grades ADD COLUMN IF NOT EXISTS weight NUMERIC DEFAULT 1;
ALTER TABLE public.class_teachers ADD COLUMN IF NOT EXISTS class_id UUID;
ALTER TABLE public.class_teachers ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT now();
ALTER TABLE public.class_teachers ADD COLUMN IF NOT EXISTS teacher_id UUID;
ALTER TABLE public.class_teachers ADD COLUMN IF NOT EXISTS user_id UUID;
ALTER TABLE public.subject_teachers ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT now();
ALTER TABLE public.subject_teachers ADD COLUMN IF NOT EXISTS subject_id UUID;
ALTER TABLE public.subject_teachers ADD COLUMN IF NOT EXISTS teacher_id UUID;
ALTER TABLE public.subject_teachers ADD COLUMN IF NOT EXISTS user_id UUID;
ALTER TABLE public.achievements ADD COLUMN IF NOT EXISTS achievement_key TEXT;
ALTER TABLE public.achievements ADD COLUMN IF NOT EXISTS unlocked_at TIMESTAMPTZ DEFAULT now();
ALTER TABLE public.achievements ADD COLUMN IF NOT EXISTS user_id UUID;
ALTER TABLE public.expenses ADD COLUMN IF NOT EXISTS amount NUMERIC;
ALTER TABLE public.expenses ADD COLUMN IF NOT EXISTS category TEXT DEFAULT 'general';
ALTER TABLE public.expenses ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT now();
ALTER TABLE public.expenses ADD COLUMN IF NOT EXISTS description TEXT;
ALTER TABLE public.expenses ADD COLUMN IF NOT EXISTS expense_date DATE DEFAULT CURRENT_DATE;
ALTER TABLE public.expenses ADD COLUMN IF NOT EXISTS user_id UUID;
ALTER TABLE public.goals ADD COLUMN IF NOT EXISTS color TEXT DEFAULT '#5F6AF7';
ALTER TABLE public.goals ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT now();
ALTER TABLE public.goals ADD COLUMN IF NOT EXISTS current NUMERIC DEFAULT 0;
ALTER TABLE public.goals ADD COLUMN IF NOT EXISTS is_completed BOOLEAN DEFAULT false;
ALTER TABLE public.goals ADD COLUMN IF NOT EXISTS target NUMERIC DEFAULT 0;
ALTER TABLE public.goals ADD COLUMN IF NOT EXISTS title TEXT;
ALTER TABLE public.goals ADD COLUMN IF NOT EXISTS unit TEXT DEFAULT '';
ALTER TABLE public.goals ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT now();
ALTER TABLE public.goals ADD COLUMN IF NOT EXISTS user_id UUID;
ALTER TABLE public.notes ADD COLUMN IF NOT EXISTS category TEXT;
ALTER TABLE public.notes ADD COLUMN IF NOT EXISTS color TEXT DEFAULT '#5F6AF7';
ALTER TABLE public.notes ADD COLUMN IF NOT EXISTS content TEXT;
ALTER TABLE public.notes ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT now();
ALTER TABLE public.notes ADD COLUMN IF NOT EXISTS is_pinned BOOLEAN DEFAULT false;
ALTER TABLE public.notes ADD COLUMN IF NOT EXISTS title TEXT;
ALTER TABLE public.notes ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT now();
ALTER TABLE public.notes ADD COLUMN IF NOT EXISTS user_id UUID;
ALTER TABLE public.classroom_posts ADD COLUMN IF NOT EXISTS attachments JSONB DEFAULT '[]'::jsonb;
ALTER TABLE public.classroom_posts ADD COLUMN IF NOT EXISTS content TEXT;
ALTER TABLE public.classroom_posts ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT now();
ALTER TABLE public.classroom_posts ADD COLUMN IF NOT EXISTS faculty faculty_type;
ALTER TABLE public.classroom_posts ADD COLUMN IF NOT EXISTS is_pinned BOOLEAN DEFAULT false;
ALTER TABLE public.classroom_posts ADD COLUMN IF NOT EXISTS is_published BOOLEAN DEFAULT true;
ALTER TABLE public.classroom_posts ADD COLUMN IF NOT EXISTS scheduled_at TIMESTAMPTZ;
ALTER TABLE public.classroom_posts ADD COLUMN IF NOT EXISTS semester INTEGER;
ALTER TABLE public.classroom_posts ADD COLUMN IF NOT EXISTS share_slug TEXT;
ALTER TABLE public.classroom_posts ADD COLUMN IF NOT EXISTS tags TEXT[] DEFAULT '{}'::text[];
ALTER TABLE public.classroom_posts ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT now();
ALTER TABLE public.classroom_posts ADD COLUMN IF NOT EXISTS user_id UUID;
ALTER TABLE public.classroom_posts ADD COLUMN IF NOT EXISTS visibility TEXT DEFAULT 'everyone';
ALTER TABLE public.post_comments ADD COLUMN IF NOT EXISTS content TEXT;
ALTER TABLE public.post_comments ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT now();
ALTER TABLE public.post_comments ADD COLUMN IF NOT EXISTS parent_id UUID;
ALTER TABLE public.post_comments ADD COLUMN IF NOT EXISTS post_id UUID;
ALTER TABLE public.post_comments ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT now();
ALTER TABLE public.post_comments ADD COLUMN IF NOT EXISTS user_id UUID;
ALTER TABLE public.post_reactions ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT now();
ALTER TABLE public.post_reactions ADD COLUMN IF NOT EXISTS emoji TEXT;
ALTER TABLE public.post_reactions ADD COLUMN IF NOT EXISTS post_id UUID;
ALTER TABLE public.post_reactions ADD COLUMN IF NOT EXISTS user_id UUID;
ALTER TABLE public.post_bookmarks ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT now();
ALTER TABLE public.post_bookmarks ADD COLUMN IF NOT EXISTS post_id UUID;
ALTER TABLE public.post_bookmarks ADD COLUMN IF NOT EXISTS user_id UUID;
ALTER TABLE public.polls ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT now();
ALTER TABLE public.polls ADD COLUMN IF NOT EXISTS options JSONB DEFAULT '[]'::jsonb;
ALTER TABLE public.polls ADD COLUMN IF NOT EXISTS question TEXT;
ALTER TABLE public.polls ADD COLUMN IF NOT EXISTS share_code TEXT;
ALTER TABLE public.polls ADD COLUMN IF NOT EXISTS user_id UUID;
ALTER TABLE public.poll_votes ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT now();
ALTER TABLE public.poll_votes ADD COLUMN IF NOT EXISTS option_index INTEGER;
ALTER TABLE public.poll_votes ADD COLUMN IF NOT EXISTS poll_id UUID;
ALTER TABLE public.poll_votes ADD COLUMN IF NOT EXISTS voter_id UUID;
ALTER TABLE public.direct_messages ADD COLUMN IF NOT EXISTS content TEXT;
ALTER TABLE public.direct_messages ADD COLUMN IF NOT EXISTS context_id UUID;
ALTER TABLE public.direct_messages ADD COLUMN IF NOT EXISTS context_type TEXT DEFAULT 'general';
ALTER TABLE public.direct_messages ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT now();
ALTER TABLE public.direct_messages ADD COLUMN IF NOT EXISTS is_read BOOLEAN DEFAULT false;
ALTER TABLE public.direct_messages ADD COLUMN IF NOT EXISTS receiver_id UUID;
ALTER TABLE public.direct_messages ADD COLUMN IF NOT EXISTS sender_id UUID;
ALTER TABLE public.campus_events ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT now();
ALTER TABLE public.campus_events ADD COLUMN IF NOT EXISTS created_by UUID;
ALTER TABLE public.campus_events ADD COLUMN IF NOT EXISTS description TEXT;
ALTER TABLE public.campus_events ADD COLUMN IF NOT EXISTS end_time TIME;
ALTER TABLE public.campus_events ADD COLUMN IF NOT EXISTS event_date DATE;
ALTER TABLE public.campus_events ADD COLUMN IF NOT EXISTS event_type TEXT DEFAULT 'general';
ALTER TABLE public.campus_events ADD COLUMN IF NOT EXISTS faculty TEXT;
ALTER TABLE public.campus_events ADD COLUMN IF NOT EXISTS is_global BOOLEAN DEFAULT false;
ALTER TABLE public.campus_events ADD COLUMN IF NOT EXISTS location TEXT;
ALTER TABLE public.campus_events ADD COLUMN IF NOT EXISTS start_time TIME;
ALTER TABLE public.campus_events ADD COLUMN IF NOT EXISTS title TEXT;
ALTER TABLE public.campus_events ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT now();
ALTER TABLE public.app_notifications ADD COLUMN IF NOT EXISTS content TEXT;
ALTER TABLE public.app_notifications ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT now();
ALTER TABLE public.app_notifications ADD COLUMN IF NOT EXISTS created_by UUID;
ALTER TABLE public.app_notifications ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT true;
ALTER TABLE public.app_notifications ADD COLUMN IF NOT EXISTS title TEXT;
ALTER TABLE public.app_notifications ADD COLUMN IF NOT EXISTS type TEXT DEFAULT 'info';
ALTER TABLE public.user_notification_reads ADD COLUMN IF NOT EXISTS notification_id UUID;
ALTER TABLE public.user_notification_reads ADD COLUMN IF NOT EXISTS read_at TIMESTAMPTZ DEFAULT now();
ALTER TABLE public.user_notification_reads ADD COLUMN IF NOT EXISTS user_id UUID;
ALTER TABLE public.user_activity_notifications ADD COLUMN IF NOT EXISTS actor_id UUID;
ALTER TABLE public.user_activity_notifications ADD COLUMN IF NOT EXISTS content TEXT;
ALTER TABLE public.user_activity_notifications ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT now();
ALTER TABLE public.user_activity_notifications ADD COLUMN IF NOT EXISTS is_read BOOLEAN DEFAULT false;
ALTER TABLE public.user_activity_notifications ADD COLUMN IF NOT EXISTS reference_id UUID;
ALTER TABLE public.user_activity_notifications ADD COLUMN IF NOT EXISTS type TEXT;
ALTER TABLE public.user_activity_notifications ADD COLUMN IF NOT EXISTS user_id UUID;
ALTER TABLE public.marketplace_listings ADD COLUMN IF NOT EXISTS category TEXT DEFAULT 'general';
ALTER TABLE public.marketplace_listings ADD COLUMN IF NOT EXISTS condition TEXT DEFAULT 'used';
ALTER TABLE public.marketplace_listings ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT now();
ALTER TABLE public.marketplace_listings ADD COLUMN IF NOT EXISTS description TEXT;
ALTER TABLE public.marketplace_listings ADD COLUMN IF NOT EXISTS image_urls TEXT[];
ALTER TABLE public.marketplace_listings ADD COLUMN IF NOT EXISTS price NUMERIC DEFAULT 0;
ALTER TABLE public.marketplace_listings ADD COLUMN IF NOT EXISTS seller_faculty TEXT;
ALTER TABLE public.marketplace_listings ADD COLUMN IF NOT EXISTS seller_name TEXT;
ALTER TABLE public.marketplace_listings ADD COLUMN IF NOT EXISTS seller_semester INTEGER;
ALTER TABLE public.marketplace_listings ADD COLUMN IF NOT EXISTS seller_username TEXT;
ALTER TABLE public.marketplace_listings ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'active';
ALTER TABLE public.marketplace_listings ADD COLUMN IF NOT EXISTS title TEXT;
ALTER TABLE public.marketplace_listings ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT now();
ALTER TABLE public.marketplace_listings ADD COLUMN IF NOT EXISTS user_id UUID;
ALTER TABLE public.tutor_profiles ADD COLUMN IF NOT EXISTS availability TEXT;
ALTER TABLE public.tutor_profiles ADD COLUMN IF NOT EXISTS bio TEXT;
ALTER TABLE public.tutor_profiles ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT now();
ALTER TABLE public.tutor_profiles ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT true;
ALTER TABLE public.tutor_profiles ADD COLUMN IF NOT EXISTS rate TEXT;
ALTER TABLE public.tutor_profiles ADD COLUMN IF NOT EXISTS subjects TEXT[];
ALTER TABLE public.tutor_profiles ADD COLUMN IF NOT EXISTS tutor_faculty TEXT;
ALTER TABLE public.tutor_profiles ADD COLUMN IF NOT EXISTS tutor_name TEXT;
ALTER TABLE public.tutor_profiles ADD COLUMN IF NOT EXISTS tutor_semester INTEGER;
ALTER TABLE public.tutor_profiles ADD COLUMN IF NOT EXISTS tutor_username TEXT;
ALTER TABLE public.tutor_profiles ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT now();
ALTER TABLE public.tutor_profiles ADD COLUMN IF NOT EXISTS user_id UUID;
ALTER TABLE public.study_rooms ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT now();
ALTER TABLE public.study_rooms ADD COLUMN IF NOT EXISTS created_by UUID;
ALTER TABLE public.study_rooms ADD COLUMN IF NOT EXISTS invite_code TEXT;
ALTER TABLE public.study_rooms ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT true;
ALTER TABLE public.study_rooms ADD COLUMN IF NOT EXISTS max_members INTEGER DEFAULT 10;
ALTER TABLE public.study_rooms ADD COLUMN IF NOT EXISTS name TEXT;
ALTER TABLE public.study_rooms ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT now();
ALTER TABLE public.study_rooms ADD COLUMN IF NOT EXISTS video_link TEXT;
ALTER TABLE public.study_room_members ADD COLUMN IF NOT EXISTS joined_at TIMESTAMPTZ DEFAULT now();
ALTER TABLE public.study_room_members ADD COLUMN IF NOT EXISTS room_id UUID;
ALTER TABLE public.study_room_members ADD COLUMN IF NOT EXISTS user_id UUID;
ALTER TABLE public.shared_links ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT now();
ALTER TABLE public.shared_links ADD COLUMN IF NOT EXISTS data JSONB DEFAULT '{}'::jsonb;
ALTER TABLE public.shared_links ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ;
ALTER TABLE public.shared_links ADD COLUMN IF NOT EXISTS include_classes BOOLEAN DEFAULT true;
ALTER TABLE public.shared_links ADD COLUMN IF NOT EXISTS include_subjects BOOLEAN DEFAULT true;
ALTER TABLE public.shared_links ADD COLUMN IF NOT EXISTS include_teachers BOOLEAN DEFAULT true;
ALTER TABLE public.shared_links ADD COLUMN IF NOT EXISTS share_code TEXT;
ALTER TABLE public.shared_links ADD COLUMN IF NOT EXISTS title TEXT DEFAULT 'Shared';
ALTER TABLE public.shared_links ADD COLUMN IF NOT EXISTS token TEXT DEFAULT gen_random_uuid()::text;
ALTER TABLE public.shared_links ADD COLUMN IF NOT EXISTS user_id UUID;
ALTER TABLE public.shared_links ADD COLUMN IF NOT EXISTS view_count INTEGER DEFAULT 0;
ALTER TABLE public.import_history ADD COLUMN IF NOT EXISTS imported_at TIMESTAMPTZ DEFAULT now();
ALTER TABLE public.import_history ADD COLUMN IF NOT EXISTS shared_link_id UUID;
ALTER TABLE public.import_history ADD COLUMN IF NOT EXISTS user_id UUID;
ALTER TABLE public.user_roles ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT now();
ALTER TABLE public.user_roles ADD COLUMN IF NOT EXISTS role app_role DEFAULT 'student';
ALTER TABLE public.user_roles ADD COLUMN IF NOT EXISTS user_id UUID;
ALTER TABLE public.user_blocks ADD COLUMN IF NOT EXISTS blocked_by UUID;
ALTER TABLE public.user_blocks ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT now();
ALTER TABLE public.user_blocks ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ;
ALTER TABLE public.user_blocks ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT true;
ALTER TABLE public.user_blocks ADD COLUMN IF NOT EXISTS reason TEXT;
ALTER TABLE public.user_blocks ADD COLUMN IF NOT EXISTS user_id UUID;
ALTER TABLE public.admin_audit_logs ADD COLUMN IF NOT EXISTS action TEXT;
ALTER TABLE public.admin_audit_logs ADD COLUMN IF NOT EXISTS admin_id UUID;
ALTER TABLE public.admin_audit_logs ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT now();
ALTER TABLE public.admin_audit_logs ADD COLUMN IF NOT EXISTS details JSONB;
ALTER TABLE public.admin_audit_logs ADD COLUMN IF NOT EXISTS reason TEXT;
ALTER TABLE public.admin_audit_logs ADD COLUMN IF NOT EXISTS target_id TEXT;
ALTER TABLE public.admin_audit_logs ADD COLUMN IF NOT EXISTS target_type TEXT;
ALTER TABLE public.system_settings ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT now();
ALTER TABLE public.system_settings ADD COLUMN IF NOT EXISTS updated_by UUID;
ALTER TABLE public.system_settings ADD COLUMN IF NOT EXISTS value JSONB DEFAULT '{"enabled": false}'::jsonb;

-- user_blocks canonical shape: history allowed, is_active, no unique.
DO $$ DECLARE c record; BEGIN
  FOR c IN SELECT con.conname FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    JOIN pg_namespace n ON n.oid = rel.relnamespace
    WHERE n.nspname='public' AND rel.relname='user_blocks' AND con.contype='u'
      AND con.conkey = ARRAY[(SELECT attnum FROM pg_attribute
        WHERE attrelid=rel.oid AND attname='user_id')]
  LOOP EXECUTE format('ALTER TABLE public.user_blocks DROP CONSTRAINT %I', c.conname); END LOOP;
  IF NOT EXISTS (SELECT 1 FROM public.user_blocks WHERE blocked_by IS NULL) THEN
    ALTER TABLE public.user_blocks ALTER COLUMN blocked_by SET NOT NULL;
  END IF;
  ALTER TABLE public.user_blocks ALTER COLUMN is_active SET DEFAULT true;
END $$;
-- Pilot user_blocks.updated_at is not a canonical column; keep it if
-- present (harmless), never created fresh. Canonical = 7 columns.

DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='uq_profiles_user_id') THEN ALTER TABLE public.profiles ADD CONSTRAINT uq_profiles_user_id UNIQUE (user_id); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='uq_achievements_user_id_achievement_key') THEN ALTER TABLE public.achievements ADD CONSTRAINT uq_achievements_user_id_achievement_key UNIQUE (user_id, achievement_key); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='uq_class_teachers_class_id_teacher_id') THEN ALTER TABLE public.class_teachers ADD CONSTRAINT uq_class_teachers_class_id_teacher_id UNIQUE (class_id, teacher_id); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='uq_subject_teachers_subject_id_teacher_id') THEN ALTER TABLE public.subject_teachers ADD CONSTRAINT uq_subject_teachers_subject_id_teacher_id UNIQUE (subject_id, teacher_id); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='uq_poll_votes_poll_id_voter_id') THEN ALTER TABLE public.poll_votes ADD CONSTRAINT uq_poll_votes_poll_id_voter_id UNIQUE (poll_id, voter_id); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='uq_post_bookmarks_user_id_post_id') THEN ALTER TABLE public.post_bookmarks ADD CONSTRAINT uq_post_bookmarks_user_id_post_id UNIQUE (user_id, post_id); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='uq_post_reactions_post_id_user_id_emoji') THEN ALTER TABLE public.post_reactions ADD CONSTRAINT uq_post_reactions_post_id_user_id_emoji UNIQUE (post_id, user_id, emoji); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='uq_study_room_members_room_id_user_id') THEN ALTER TABLE public.study_room_members ADD CONSTRAINT uq_study_room_members_room_id_user_id UNIQUE (room_id, user_id); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='uq_user_notification_reads_user_id_notification_id') THEN ALTER TABLE public.user_notification_reads ADD CONSTRAINT uq_user_notification_reads_user_id_notification_id UNIQUE (user_id, notification_id); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='uq_user_roles_user_id_role') THEN ALTER TABLE public.user_roles ADD CONSTRAINT uq_user_roles_user_id_role UNIQUE (user_id, role); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='uq_import_history_user_id_shared_link_id') THEN ALTER TABLE public.import_history ADD CONSTRAINT uq_import_history_user_id_shared_link_id UNIQUE (user_id, shared_link_id); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='uq_shared_links_token') THEN ALTER TABLE public.shared_links ADD CONSTRAINT uq_shared_links_token UNIQUE (token); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='uq_shared_links_share_code') THEN ALTER TABLE public.shared_links ADD CONSTRAINT uq_shared_links_share_code UNIQUE (share_code); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='uq_polls_share_code') THEN ALTER TABLE public.polls ADD CONSTRAINT uq_polls_share_code UNIQUE (share_code); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='uq_classroom_posts_share_slug') THEN ALTER TABLE public.classroom_posts ADD CONSTRAINT uq_classroom_posts_share_slug UNIQUE (share_slug); END IF; END $$;
-- Stage 1.9 G17: source uniques/checks found missing in canonical
-- (docs/schema-diff-disposition.md); restored, source data satisfies them.
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='uq_tutor_profiles_user_id') THEN ALTER TABLE public.tutor_profiles ADD CONSTRAINT uq_tutor_profiles_user_id UNIQUE (user_id); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='uq_study_rooms_invite_code') THEN ALTER TABLE public.study_rooms ADD CONSTRAINT uq_study_rooms_invite_code UNIQUE (invite_code); END IF; END $$;
CREATE UNIQUE INDEX IF NOT EXISTS uq_profiles_username ON public.profiles (username) WHERE username IS NOT NULL;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='ck_classroom_posts_semester') THEN ALTER TABLE public.classroom_posts ADD CONSTRAINT ck_classroom_posts_semester CHECK (semester >= 1 AND semester <= 8); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='ck_post_reactions_emoji') THEN ALTER TABLE public.post_reactions ADD CONSTRAINT ck_post_reactions_emoji CHECK (emoji = ANY (ARRAY['🔥'::text, '👍'::text, '🤡'::text, '❤️'::text, '😢'::text])); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='ck_profiles_username_format') THEN ALTER TABLE public.profiles ADD CONSTRAINT ck_profiles_username_format CHECK (username IS NULL OR (length(username) >= 3 AND length(username) <= 30 AND username ~ '^[a-z0-9_]+$')); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='ck_profiles_semester') THEN ALTER TABLE public.profiles ADD CONSTRAINT ck_profiles_semester CHECK (semester IS NULL OR (semester >= 1 AND semester <= 8)); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='ck_profiles_start_of_week') THEN ALTER TABLE public.profiles ADD CONSTRAINT ck_profiles_start_of_week CHECK (start_of_week IN (0,1)); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='ck_profiles_primary_color') THEN ALTER TABLE public.profiles ADD CONSTRAINT ck_profiles_primary_color CHECK (primary_color ~ '^#[0-9A-Fa-f]{6}$'); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='ck_classes_day') THEN ALTER TABLE public.classes ADD CONSTRAINT ck_classes_day CHECK (day >= 0 AND day <= 6); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='ck_poll_votes_option_index') THEN ALTER TABLE public.poll_votes ADD CONSTRAINT ck_poll_votes_option_index CHECK (option_index >= 0); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='ck_shared_links_view_count') THEN ALTER TABLE public.shared_links ADD CONSTRAINT ck_shared_links_view_count CHECK (view_count >= 0); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='ck_study_rooms_max_members') THEN ALTER TABLE public.study_rooms ADD CONSTRAINT ck_study_rooms_max_members CHECK (max_members > 0); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='ck_marketplace_listings_price') THEN ALTER TABLE public.marketplace_listings ADD CONSTRAINT ck_marketplace_listings_price CHECK (price >= 0); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='ck_grades_max_score') THEN ALTER TABLE public.grades ADD CONSTRAINT ck_grades_max_score CHECK (max_score > 0); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='fk_subjects_teacher_id') THEN ALTER TABLE public.subjects ADD CONSTRAINT fk_subjects_teacher_id FOREIGN KEY (teacher_id) REFERENCES public.teachers(id) ON DELETE SET NULL; END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='fk_tasks_subject_id') THEN ALTER TABLE public.tasks ADD CONSTRAINT fk_tasks_subject_id FOREIGN KEY (subject_id) REFERENCES public.subjects(id) ON DELETE SET NULL; END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='fk_classes_subject_id') THEN ALTER TABLE public.classes ADD CONSTRAINT fk_classes_subject_id FOREIGN KEY (subject_id) REFERENCES public.subjects(id) ON DELETE CASCADE; END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='fk_attendance_subject_id') THEN ALTER TABLE public.attendance ADD CONSTRAINT fk_attendance_subject_id FOREIGN KEY (subject_id) REFERENCES public.subjects(id) ON DELETE CASCADE; END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='fk_attendance_class_id') THEN ALTER TABLE public.attendance ADD CONSTRAINT fk_attendance_class_id FOREIGN KEY (class_id) REFERENCES public.classes(id) ON DELETE SET NULL; END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='fk_grades_subject_id') THEN ALTER TABLE public.grades ADD CONSTRAINT fk_grades_subject_id FOREIGN KEY (subject_id) REFERENCES public.subjects(id) ON DELETE CASCADE; END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='fk_grades_term_id') THEN ALTER TABLE public.grades ADD CONSTRAINT fk_grades_term_id FOREIGN KEY (term_id) REFERENCES public.terms(id) ON DELETE CASCADE; END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='fk_class_teachers_class_id') THEN ALTER TABLE public.class_teachers ADD CONSTRAINT fk_class_teachers_class_id FOREIGN KEY (class_id) REFERENCES public.classes(id) ON DELETE CASCADE; END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='fk_class_teachers_teacher_id') THEN ALTER TABLE public.class_teachers ADD CONSTRAINT fk_class_teachers_teacher_id FOREIGN KEY (teacher_id) REFERENCES public.teachers(id) ON DELETE CASCADE; END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='fk_subject_teachers_subject_id') THEN ALTER TABLE public.subject_teachers ADD CONSTRAINT fk_subject_teachers_subject_id FOREIGN KEY (subject_id) REFERENCES public.subjects(id) ON DELETE CASCADE; END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='fk_subject_teachers_teacher_id') THEN ALTER TABLE public.subject_teachers ADD CONSTRAINT fk_subject_teachers_teacher_id FOREIGN KEY (teacher_id) REFERENCES public.teachers(id) ON DELETE CASCADE; END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='fk_post_comments_post_id') THEN ALTER TABLE public.post_comments ADD CONSTRAINT fk_post_comments_post_id FOREIGN KEY (post_id) REFERENCES public.classroom_posts(id) ON DELETE CASCADE; END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='fk_post_comments_parent_id') THEN ALTER TABLE public.post_comments ADD CONSTRAINT fk_post_comments_parent_id FOREIGN KEY (parent_id) REFERENCES public.post_comments(id) ON DELETE CASCADE; END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='fk_post_reactions_post_id') THEN ALTER TABLE public.post_reactions ADD CONSTRAINT fk_post_reactions_post_id FOREIGN KEY (post_id) REFERENCES public.classroom_posts(id) ON DELETE CASCADE; END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='fk_post_bookmarks_post_id') THEN ALTER TABLE public.post_bookmarks ADD CONSTRAINT fk_post_bookmarks_post_id FOREIGN KEY (post_id) REFERENCES public.classroom_posts(id) ON DELETE CASCADE; END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='fk_poll_votes_poll_id') THEN ALTER TABLE public.poll_votes ADD CONSTRAINT fk_poll_votes_poll_id FOREIGN KEY (poll_id) REFERENCES public.polls(id) ON DELETE CASCADE; END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='fk_study_room_members_room_id') THEN ALTER TABLE public.study_room_members ADD CONSTRAINT fk_study_room_members_room_id FOREIGN KEY (room_id) REFERENCES public.study_rooms(id) ON DELETE CASCADE; END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='fk_user_notification_reads_notification_id') THEN ALTER TABLE public.user_notification_reads ADD CONSTRAINT fk_user_notification_reads_notification_id FOREIGN KEY (notification_id) REFERENCES public.app_notifications(id) ON DELETE CASCADE; END IF; END $$;
CREATE INDEX IF NOT EXISTS idx_achievements_user_id ON public.achievements (user_id);
CREATE INDEX IF NOT EXISTS idx_app_notifications_created_by ON public.app_notifications (created_by);
CREATE INDEX IF NOT EXISTS idx_attendance_class_id ON public.attendance (class_id);
CREATE INDEX IF NOT EXISTS idx_attendance_subject_id ON public.attendance (subject_id);
CREATE INDEX IF NOT EXISTS idx_attendance_user_id ON public.attendance (user_id);
CREATE INDEX IF NOT EXISTS idx_campus_events_created_by ON public.campus_events (created_by);
CREATE INDEX IF NOT EXISTS idx_class_teachers_class_id ON public.class_teachers (class_id);
CREATE INDEX IF NOT EXISTS idx_class_teachers_teacher_id ON public.class_teachers (teacher_id);
CREATE INDEX IF NOT EXISTS idx_class_teachers_user_id ON public.class_teachers (user_id);
CREATE INDEX IF NOT EXISTS idx_classes_subject_id ON public.classes (subject_id);
CREATE INDEX IF NOT EXISTS idx_classes_user_id ON public.classes (user_id);
CREATE INDEX IF NOT EXISTS idx_classroom_posts_user_id ON public.classroom_posts (user_id);
CREATE INDEX IF NOT EXISTS idx_direct_messages_receiver_id ON public.direct_messages (receiver_id);
CREATE INDEX IF NOT EXISTS idx_direct_messages_sender_id ON public.direct_messages (sender_id);
CREATE INDEX IF NOT EXISTS idx_expenses_user_id ON public.expenses (user_id);
CREATE INDEX IF NOT EXISTS idx_goals_user_id ON public.goals (user_id);
CREATE INDEX IF NOT EXISTS idx_grades_subject_id ON public.grades (subject_id);
CREATE INDEX IF NOT EXISTS idx_grades_term_id ON public.grades (term_id);
CREATE INDEX IF NOT EXISTS idx_grades_user_id ON public.grades (user_id);
CREATE INDEX IF NOT EXISTS idx_import_history_user_id ON public.import_history (user_id);
CREATE INDEX IF NOT EXISTS idx_marketplace_listings_user_id ON public.marketplace_listings (user_id);
CREATE INDEX IF NOT EXISTS idx_notes_user_id ON public.notes (user_id);
CREATE INDEX IF NOT EXISTS idx_poll_votes_poll_id ON public.poll_votes (poll_id);
CREATE INDEX IF NOT EXISTS idx_poll_votes_voter_id ON public.poll_votes (voter_id);
CREATE INDEX IF NOT EXISTS idx_polls_user_id ON public.polls (user_id);
CREATE INDEX IF NOT EXISTS idx_post_bookmarks_post_id ON public.post_bookmarks (post_id);
CREATE INDEX IF NOT EXISTS idx_post_bookmarks_user_id ON public.post_bookmarks (user_id);
CREATE INDEX IF NOT EXISTS idx_post_comments_parent_id ON public.post_comments (parent_id);
CREATE INDEX IF NOT EXISTS idx_post_comments_post_id ON public.post_comments (post_id);
CREATE INDEX IF NOT EXISTS idx_post_comments_user_id ON public.post_comments (user_id);
CREATE INDEX IF NOT EXISTS idx_post_reactions_post_id ON public.post_reactions (post_id);
CREATE INDEX IF NOT EXISTS idx_post_reactions_user_id ON public.post_reactions (user_id);
CREATE INDEX IF NOT EXISTS idx_profiles_user_id ON public.profiles (user_id);
CREATE INDEX IF NOT EXISTS idx_shared_links_user_id ON public.shared_links (user_id);
CREATE INDEX IF NOT EXISTS idx_study_room_members_room_id ON public.study_room_members (room_id);
CREATE INDEX IF NOT EXISTS idx_study_room_members_user_id ON public.study_room_members (user_id);
CREATE INDEX IF NOT EXISTS idx_study_rooms_created_by ON public.study_rooms (created_by);
CREATE INDEX IF NOT EXISTS idx_subject_teachers_subject_id ON public.subject_teachers (subject_id);
CREATE INDEX IF NOT EXISTS idx_subject_teachers_teacher_id ON public.subject_teachers (teacher_id);
CREATE INDEX IF NOT EXISTS idx_subject_teachers_user_id ON public.subject_teachers (user_id);
CREATE INDEX IF NOT EXISTS idx_subjects_teacher_id ON public.subjects (teacher_id);
CREATE INDEX IF NOT EXISTS idx_subjects_user_id ON public.subjects (user_id);
CREATE INDEX IF NOT EXISTS idx_tasks_subject_id ON public.tasks (subject_id);
CREATE INDEX IF NOT EXISTS idx_tasks_user_id ON public.tasks (user_id);
CREATE INDEX IF NOT EXISTS idx_teachers_user_id ON public.teachers (user_id);
CREATE INDEX IF NOT EXISTS idx_terms_user_id ON public.terms (user_id);
CREATE INDEX IF NOT EXISTS idx_tutor_profiles_user_id ON public.tutor_profiles (user_id);
CREATE INDEX IF NOT EXISTS idx_user_activity_notifications_actor_id ON public.user_activity_notifications (actor_id);
CREATE INDEX IF NOT EXISTS idx_user_activity_notifications_user_id ON public.user_activity_notifications (user_id);
CREATE INDEX IF NOT EXISTS idx_user_blocks_blocked_by ON public.user_blocks (blocked_by);
CREATE INDEX IF NOT EXISTS idx_user_blocks_user_id ON public.user_blocks (user_id);
CREATE INDEX IF NOT EXISTS idx_user_notification_reads_notification_id ON public.user_notification_reads (notification_id);
CREATE INDEX IF NOT EXISTS idx_user_notification_reads_user_id ON public.user_notification_reads (user_id);
CREATE INDEX IF NOT EXISTS idx_user_roles_user_id ON public.user_roles (user_id);
CREATE INDEX IF NOT EXISTS idx_user_blocks_active ON public.user_blocks (user_id, is_active, expires_at);
CREATE INDEX IF NOT EXISTS idx_classroom_posts_scope ON public.classroom_posts (is_published, visibility, faculty, semester);
CREATE INDEX IF NOT EXISTS idx_user_activity_unread ON public.user_activity_notifications (user_id, is_read);
CREATE INDEX IF NOT EXISTS idx_profiles_scope ON public.profiles (faculty, semester);
INSERT INTO public.system_settings (key, value) VALUES ('maintenance_mode', '{"enabled": false}'::jsonb)
ON CONFLICT (key) DO NOTHING;


-- cd_private authorization helpers. SECURITY DEFINER = migration
-- owner; owner gets an explicit owner policy below so FORCE RLS does
-- not silently empty these reads. Runtime roles get EXECUTE only.
CREATE OR REPLACE FUNCTION cd_private.current_user_id() RETURNS UUID
LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT NULLIF(pg_catalog.current_setting('app.user_id', true), '')::uuid
$$;
CREATE OR REPLACE FUNCTION cd_private.is_blocked(uid UUID) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT uid IS NOT NULL AND uid = cd_private.current_user_id() AND (
    EXISTS (SELECT 1 FROM public.user_blocks b WHERE b.user_id = uid
      AND b.is_active AND (b.expires_at IS NULL OR b.expires_at > pg_catalog.now()))
    OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.user_id = uid
      AND (p.is_soft_deleted OR p.is_shadow_banned)))
$$;
CREATE OR REPLACE FUNCTION cd_private.has_role(uid UUID, wanted public.app_role) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT uid IS NOT NULL AND uid = cd_private.current_user_id()
    AND EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = uid AND r.role = wanted)
$$;
CREATE OR REPLACE FUNCTION cd_private.has_any_role(uid UUID, wanted public.app_role[]) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT uid IS NOT NULL AND uid = cd_private.current_user_id()
    AND EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = uid AND r.role = ANY(wanted))
$$;
-- Maintenance boolean for anonymous/authenticated callers; a
-- blocked/soft-deleted identity gets NULL (denied everywhere except
-- own-profile read, Stage 1.9 G15 coverage finding).
CREATE OR REPLACE FUNCTION cd_private.maintenance_mode() RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT CASE
    WHEN cd_private.current_user_id() IS NOT NULL
      AND cd_private.is_blocked(cd_private.current_user_id()) THEN NULL
    ELSE COALESCE((SELECT (value ->> 'enabled')::boolean FROM public.system_settings
      WHERE key = 'maintenance_mode'), false)
  END
$$;
CREATE OR REPLACE FUNCTION cd_private.ok() RETURNS BOOLEAN
LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT cd_private.current_user_id() IS NOT NULL
    AND NOT cd_private.is_blocked(cd_private.current_user_id())
$$;
CREATE OR REPLACE FUNCTION cd_private.can_view_post(pid UUID) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT cd_private.ok() AND EXISTS (
    SELECT 1 FROM public.classroom_posts p
    LEFT JOIN public.profiles viewer ON viewer.user_id = cd_private.current_user_id()
    WHERE p.id = pid AND (
      p.user_id = cd_private.current_user_id()
      OR cd_private.has_any_role(cd_private.current_user_id(), ARRAY['cr','admin','super_admin']::public.app_role[])
      OR (p.is_published AND p.visibility = 'everyone'
        AND (p.faculty IS NULL OR p.faculty = viewer.faculty)
        AND (p.semester IS NULL OR p.semester = viewer.semester))))
$$;
CREATE OR REPLACE FUNCTION cd_private.shared_link_exists(lid UUID) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (SELECT 1 FROM public.shared_links WHERE id = lid)
$$;
CREATE OR REPLACE FUNCTION cd_private.current_faculty() RETURNS TEXT
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT faculty::text FROM public.profiles WHERE user_id = cd_private.current_user_id()
$$;
CREATE OR REPLACE FUNCTION cd_private.current_semester() RETURNS INTEGER
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT semester FROM public.profiles WHERE user_id = cd_private.current_user_id()
$$;
-- Token/code-scoped shared-link read (anonymous allowed). Returns
-- only the link payload, enforces expiry, counts the view.
CREATE OR REPLACE FUNCTION cd_private.shared_link_by_token(tok TEXT) RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $$
DECLARE r public.shared_links%ROWTYPE;
BEGIN
  IF cd_private.current_user_id() IS NOT NULL
     AND cd_private.is_blocked(cd_private.current_user_id()) THEN RETURN NULL; END IF;
  UPDATE public.shared_links SET view_count = view_count + 1
    WHERE token = tok AND (expires_at IS NULL OR expires_at > pg_catalog.now())
    RETURNING * INTO r;
  IF NOT FOUND THEN RETURN NULL; END IF;
  RETURN pg_catalog.jsonb_build_object('id',r.id,'title',r.title,'data',r.data,
    'include_classes',r.include_classes,'include_subjects',r.include_subjects,
    'include_teachers',r.include_teachers,'expires_at',r.expires_at,'view_count',r.view_count);
END $$;
CREATE OR REPLACE FUNCTION cd_private.shared_link_by_code(code TEXT) RETURNS JSONB
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $$
DECLARE r public.shared_links%ROWTYPE;
BEGIN
  IF cd_private.current_user_id() IS NOT NULL
     AND cd_private.is_blocked(cd_private.current_user_id()) THEN RETURN NULL; END IF;
  UPDATE public.shared_links SET view_count = view_count + 1
    WHERE share_code = code AND (expires_at IS NULL OR expires_at > pg_catalog.now())
    RETURNING * INTO r;
  IF NOT FOUND THEN RETURN NULL; END IF;
  RETURN pg_catalog.jsonb_build_object('id',r.id,'title',r.title,'data',r.data,
    'include_classes',r.include_classes,'include_subjects',r.include_subjects,
    'include_teachers',r.include_teachers,'expires_at',r.expires_at,'view_count',r.view_count);
END $$;
-- Public profile projection: every show_* flag enforced here; direct
-- table reads of other profiles are denied by RLS.
CREATE OR REPLACE FUNCTION cd_private.public_profile(target UUID) RETURNS JSONB
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT CASE WHEN NOT cd_private.ok() THEN NULL ELSE (
    SELECT pg_catalog.jsonb_build_object(
      'user_id',p.user_id,'username',p.username,'name',p.name,'avatar_url',p.avatar_url,
      'headline',CASE WHEN p.show_headline THEN p.headline END,
      'bio',CASE WHEN p.show_bio THEN p.bio END,
      'blood_group',CASE WHEN p.show_blood_group THEN p.blood_group END,
      'class_id',CASE WHEN p.show_class_id THEN p.class_id END,
      'email',CASE WHEN p.show_email THEN p.email END,
      'faculty',CASE WHEN p.show_faculty THEN p.faculty::text END,
      'location',CASE WHEN p.show_location THEN p.location END,
      'reg_number',CASE WHEN p.show_reg_number THEN p.reg_number END,
      'semester',CASE WHEN p.show_semester THEN p.semester END,
      'skills',CASE WHEN p.show_skills THEN p.skills END,
      'social_links',CASE WHEN p.show_social_links THEN p.social_links END,
      'show_achievements',p.show_achievements,
      'visit_streak',CASE WHEN p.show_stats THEN p.visit_streak END,
      'total_visits',CASE WHEN p.show_stats THEN p.total_visits END)
    FROM public.profiles p WHERE p.user_id = target
      AND NOT p.is_soft_deleted AND NOT p.is_shadow_banned) END
$$;
CREATE OR REPLACE FUNCTION cd_private.public_tutor_profiles() RETURNS SETOF JSONB
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT pg_catalog.jsonb_build_object('user_id',user_id,'tutor_name',tutor_name,
    'tutor_username',tutor_username,'tutor_faculty',tutor_faculty,
    'tutor_semester',tutor_semester,'subjects',subjects,'rate',rate,
    'availability',availability,'bio',bio)
  FROM public.tutor_profiles WHERE is_active AND cd_private.ok()
$$;
CREATE OR REPLACE FUNCTION cd_private.poll_vote_counts(pid UUID)
RETURNS TABLE(option_index INTEGER, votes BIGINT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT v.option_index, pg_catalog.count(*) FROM public.poll_votes v
  WHERE v.poll_id = pid AND cd_private.ok() GROUP BY v.option_index
$$;
-- Provisioning (Stage 1.9 G16, default deny): idempotent profile
-- creation gated on eligibility. A profile-less identity is
-- provisioned only when it already holds a role, or when the server
-- asserts a proven new signup via grant_default_student=true (which
-- then also inserts the default student role; students have no
-- direct user_roles insert). The parameter defaults to FALSE and is
-- a trusted server-side assertion, never client input: an imported
-- role-less identity raises role_pending (42501) and inserts neither
-- profile nor role until an explicit owner/admin role grant audited
-- in admin_audit_logs. An existing profile is returned unchanged and
-- no role is granted for it here (API access stays role-gated).
DROP FUNCTION IF EXISTS cd_private.provision_user(TEXT);
CREATE OR REPLACE FUNCTION cd_private.provision_user(
  display_name TEXT DEFAULT 'Student',
  grant_default_student BOOLEAN DEFAULT false,
  profile_email TEXT DEFAULT NULL)
RETURNS UUID LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $$
DECLARE uid UUID := cd_private.current_user_id(); pid UUID;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'provision_user requires app.user_id'; END IF;
  SELECT id INTO pid FROM public.profiles WHERE user_id = uid;
  IF pid IS NOT NULL THEN
    IF COALESCE(grant_default_student, false) THEN
      INSERT INTO public.user_roles (user_id, role) VALUES (uid, 'student')
        ON CONFLICT (user_id, role) DO NOTHING;
    END IF;
    RETURN pid;
  END IF;
  IF NOT COALESCE(grant_default_student, false)
     AND NOT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = uid) THEN
    RAISE EXCEPTION 'role_pending: no role grant for this identity'
      USING ERRCODE = '42501';
  END IF;
  INSERT INTO public.profiles (user_id, name, email)
    VALUES (uid, COALESCE(NULLIF(display_name,''),'Student'), profile_email)
    ON CONFLICT (user_id) DO NOTHING;
  IF COALESCE(grant_default_student, false) THEN
    INSERT INTO public.user_roles (user_id, role) VALUES (uid, 'student')
      ON CONFLICT (user_id, role) DO NOTHING;
  END IF;
  SELECT id INTO pid FROM public.profiles WHERE user_id = uid;
  RETURN pid;
END $$;
-- Activity notifications: no direct insert grant; API calls this in
-- the same transaction as the triggering action. Actor = session.
CREATE OR REPLACE FUNCTION cd_private.create_activity_notification(
  recipient UUID, ntype TEXT, reference UUID DEFAULT NULL, body TEXT DEFAULT NULL)
RETURNS UUID LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $$
DECLARE nid UUID;
BEGIN
  IF NOT cd_private.ok() OR recipient IS NULL
     OR recipient = cd_private.current_user_id() THEN RETURN NULL; END IF;
  INSERT INTO public.user_activity_notifications (user_id, actor_id, type, reference_id, content)
    VALUES (recipient, cd_private.current_user_id(), ntype, reference, body)
    RETURNING id INTO nid;
  RETURN nid;
END $$;
-- Compatibility wrappers for api/_lib/db.ts (pilot names). New code
-- should call cd_private.* directly.
CREATE OR REPLACE FUNCTION public.cd_is_blocked(uid UUID) RETURNS BOOLEAN
LANGUAGE sql STABLE SET search_path = '' AS $$ SELECT cd_private.is_blocked(uid) $$;
CREATE OR REPLACE FUNCTION public.cd_maintenance_mode() RETURNS BOOLEAN
LANGUAGE sql STABLE SET search_path = '' AS $$ SELECT cd_private.maintenance_mode() $$;
CREATE OR REPLACE FUNCTION public.cd_current_user_id() RETURNS UUID
LANGUAGE sql STABLE SET search_path = '' AS $$ SELECT cd_private.current_user_id() $$;

REVOKE ALL ON FUNCTION cd_private.current_user_id() FROM PUBLIC, cd_auth;
GRANT EXECUTE ON FUNCTION cd_private.current_user_id() TO cd_app;
REVOKE ALL ON FUNCTION cd_private.is_blocked(UUID) FROM PUBLIC, cd_auth;
GRANT EXECUTE ON FUNCTION cd_private.is_blocked(UUID) TO cd_app;
REVOKE ALL ON FUNCTION cd_private.has_role(UUID, public.app_role) FROM PUBLIC, cd_auth;
GRANT EXECUTE ON FUNCTION cd_private.has_role(UUID, public.app_role) TO cd_app;
REVOKE ALL ON FUNCTION cd_private.has_any_role(UUID, public.app_role[]) FROM PUBLIC, cd_auth;
GRANT EXECUTE ON FUNCTION cd_private.has_any_role(UUID, public.app_role[]) TO cd_app;
REVOKE ALL ON FUNCTION cd_private.maintenance_mode() FROM PUBLIC, cd_auth;
GRANT EXECUTE ON FUNCTION cd_private.maintenance_mode() TO cd_app;
REVOKE ALL ON FUNCTION cd_private.ok() FROM PUBLIC, cd_auth;
GRANT EXECUTE ON FUNCTION cd_private.ok() TO cd_app;
REVOKE ALL ON FUNCTION cd_private.can_view_post(UUID) FROM PUBLIC, cd_auth;
GRANT EXECUTE ON FUNCTION cd_private.can_view_post(UUID) TO cd_app;
REVOKE ALL ON FUNCTION cd_private.shared_link_exists(UUID) FROM PUBLIC, cd_auth;
GRANT EXECUTE ON FUNCTION cd_private.shared_link_exists(UUID) TO cd_app;
REVOKE ALL ON FUNCTION cd_private.current_faculty() FROM PUBLIC, cd_auth;
GRANT EXECUTE ON FUNCTION cd_private.current_faculty() TO cd_app;
REVOKE ALL ON FUNCTION cd_private.current_semester() FROM PUBLIC, cd_auth;
GRANT EXECUTE ON FUNCTION cd_private.current_semester() TO cd_app;
REVOKE ALL ON FUNCTION cd_private.shared_link_by_token(TEXT) FROM PUBLIC, cd_auth;
GRANT EXECUTE ON FUNCTION cd_private.shared_link_by_token(TEXT) TO cd_app;
REVOKE ALL ON FUNCTION cd_private.shared_link_by_code(TEXT) FROM PUBLIC, cd_auth;
GRANT EXECUTE ON FUNCTION cd_private.shared_link_by_code(TEXT) TO cd_app;
REVOKE ALL ON FUNCTION cd_private.public_profile(UUID) FROM PUBLIC, cd_auth;
GRANT EXECUTE ON FUNCTION cd_private.public_profile(UUID) TO cd_app;
REVOKE ALL ON FUNCTION cd_private.public_tutor_profiles() FROM PUBLIC, cd_auth;
GRANT EXECUTE ON FUNCTION cd_private.public_tutor_profiles() TO cd_app;
REVOKE ALL ON FUNCTION cd_private.poll_vote_counts(UUID) FROM PUBLIC, cd_auth;
GRANT EXECUTE ON FUNCTION cd_private.poll_vote_counts(UUID) TO cd_app;
REVOKE ALL ON FUNCTION cd_private.provision_user(TEXT, BOOLEAN, TEXT) FROM PUBLIC, cd_auth;
GRANT EXECUTE ON FUNCTION cd_private.provision_user(TEXT, BOOLEAN, TEXT) TO cd_app;
REVOKE ALL ON FUNCTION cd_private.create_activity_notification(UUID, TEXT, UUID, TEXT) FROM PUBLIC, cd_auth;
GRANT EXECUTE ON FUNCTION cd_private.create_activity_notification(UUID, TEXT, UUID, TEXT) TO cd_app;
REVOKE ALL ON FUNCTION public.cd_is_blocked(UUID) FROM PUBLIC, cd_auth;
GRANT EXECUTE ON FUNCTION public.cd_is_blocked(UUID) TO cd_app;
REVOKE ALL ON FUNCTION public.cd_maintenance_mode() FROM PUBLIC, cd_auth;
GRANT EXECUTE ON FUNCTION public.cd_maintenance_mode() TO cd_app;
REVOKE ALL ON FUNCTION public.cd_current_user_id() FROM PUBLIC, cd_auth;
GRANT EXECUTE ON FUNCTION public.cd_current_user_id() TO cd_app;

CREATE OR REPLACE FUNCTION cd_private.set_updated_at() RETURNS TRIGGER
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN NEW.updated_at := pg_catalog.now(); RETURN NEW; END $$;
CREATE OR REPLACE FUNCTION cd_private.gen_share_code() RETURNS TRIGGER
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW.share_code IS NULL THEN
    NEW.share_code := pg_catalog.substr(pg_catalog.md5(pg_catalog.gen_random_uuid()::text),1,8);
  END IF; RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION cd_private.gen_share_slug() RETURNS TRIGGER
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW.share_slug IS NULL THEN
    NEW.share_slug := pg_catalog.substr(pg_catalog.md5(pg_catalog.gen_random_uuid()::text),1,10);
  END IF; RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION cd_private.set_updated_at(), cd_private.gen_share_code(), cd_private.gen_share_slug() FROM PUBLIC;

DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_updated_at BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION cd_private.set_updated_at();
DROP TRIGGER IF EXISTS trg_teachers_updated_at ON public.teachers;
CREATE TRIGGER trg_teachers_updated_at BEFORE UPDATE ON public.teachers FOR EACH ROW EXECUTE FUNCTION cd_private.set_updated_at();
DROP TRIGGER IF EXISTS trg_terms_updated_at ON public.terms;
CREATE TRIGGER trg_terms_updated_at BEFORE UPDATE ON public.terms FOR EACH ROW EXECUTE FUNCTION cd_private.set_updated_at();
DROP TRIGGER IF EXISTS trg_subjects_updated_at ON public.subjects;
CREATE TRIGGER trg_subjects_updated_at BEFORE UPDATE ON public.subjects FOR EACH ROW EXECUTE FUNCTION cd_private.set_updated_at();
DROP TRIGGER IF EXISTS trg_classes_updated_at ON public.classes;
CREATE TRIGGER trg_classes_updated_at BEFORE UPDATE ON public.classes FOR EACH ROW EXECUTE FUNCTION cd_private.set_updated_at();
DROP TRIGGER IF EXISTS trg_tasks_updated_at ON public.tasks;
CREATE TRIGGER trg_tasks_updated_at BEFORE UPDATE ON public.tasks FOR EACH ROW EXECUTE FUNCTION cd_private.set_updated_at();
DROP TRIGGER IF EXISTS trg_grades_updated_at ON public.grades;
CREATE TRIGGER trg_grades_updated_at BEFORE UPDATE ON public.grades FOR EACH ROW EXECUTE FUNCTION cd_private.set_updated_at();
DROP TRIGGER IF EXISTS trg_attendance_updated_at ON public.attendance;
CREATE TRIGGER trg_attendance_updated_at BEFORE UPDATE ON public.attendance FOR EACH ROW EXECUTE FUNCTION cd_private.set_updated_at();
DROP TRIGGER IF EXISTS trg_goals_updated_at ON public.goals;
CREATE TRIGGER trg_goals_updated_at BEFORE UPDATE ON public.goals FOR EACH ROW EXECUTE FUNCTION cd_private.set_updated_at();
DROP TRIGGER IF EXISTS trg_classroom_posts_updated_at ON public.classroom_posts;
CREATE TRIGGER trg_classroom_posts_updated_at BEFORE UPDATE ON public.classroom_posts FOR EACH ROW EXECUTE FUNCTION cd_private.set_updated_at();
DROP TRIGGER IF EXISTS trg_post_comments_updated_at ON public.post_comments;
CREATE TRIGGER trg_post_comments_updated_at BEFORE UPDATE ON public.post_comments FOR EACH ROW EXECUTE FUNCTION cd_private.set_updated_at();
DROP TRIGGER IF EXISTS trg_notes_updated_at ON public.notes;
CREATE TRIGGER trg_notes_updated_at BEFORE UPDATE ON public.notes FOR EACH ROW EXECUTE FUNCTION cd_private.set_updated_at();
DROP TRIGGER IF EXISTS trg_shared_links_share_code ON public.shared_links;
CREATE TRIGGER trg_shared_links_share_code BEFORE INSERT ON public.shared_links FOR EACH ROW EXECUTE FUNCTION cd_private.gen_share_code();
DROP TRIGGER IF EXISTS trg_polls_share_code ON public.polls;
CREATE TRIGGER trg_polls_share_code BEFORE INSERT ON public.polls FOR EACH ROW EXECUTE FUNCTION cd_private.gen_share_code();
DROP TRIGGER IF EXISTS trg_classroom_posts_share_slug ON public.classroom_posts;
CREATE TRIGGER trg_classroom_posts_share_slug BEFORE INSERT ON public.classroom_posts FOR EACH ROW EXECUTE FUNCTION cd_private.gen_share_slug();
-- Notify triggers (message/reaction/comment) are intentionally NOT
-- ported: API inserts via cd_private.create_activity_notification in
-- the same transaction (schema-reconciliation disposition).


-- RLS: ENABLE + FORCE on 35/35, 125 cd_app policies + 35 owner policies.
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles FORCE ROW LEVEL SECURITY;
ALTER TABLE public.teachers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.teachers FORCE ROW LEVEL SECURITY;
ALTER TABLE public.terms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.terms FORCE ROW LEVEL SECURITY;
ALTER TABLE public.subjects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subjects FORCE ROW LEVEL SECURITY;
ALTER TABLE public.classes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.classes FORCE ROW LEVEL SECURITY;
ALTER TABLE public.tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tasks FORCE ROW LEVEL SECURITY;
ALTER TABLE public.attendance ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance FORCE ROW LEVEL SECURITY;
ALTER TABLE public.grades ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.grades FORCE ROW LEVEL SECURITY;
ALTER TABLE public.class_teachers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.class_teachers FORCE ROW LEVEL SECURITY;
ALTER TABLE public.subject_teachers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subject_teachers FORCE ROW LEVEL SECURITY;
ALTER TABLE public.achievements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.achievements FORCE ROW LEVEL SECURITY;
ALTER TABLE public.expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expenses FORCE ROW LEVEL SECURITY;
ALTER TABLE public.goals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.goals FORCE ROW LEVEL SECURITY;
ALTER TABLE public.notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notes FORCE ROW LEVEL SECURITY;
ALTER TABLE public.classroom_posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.classroom_posts FORCE ROW LEVEL SECURITY;
ALTER TABLE public.post_comments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.post_comments FORCE ROW LEVEL SECURITY;
ALTER TABLE public.post_reactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.post_reactions FORCE ROW LEVEL SECURITY;
ALTER TABLE public.post_bookmarks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.post_bookmarks FORCE ROW LEVEL SECURITY;
ALTER TABLE public.polls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.polls FORCE ROW LEVEL SECURITY;
ALTER TABLE public.poll_votes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.poll_votes FORCE ROW LEVEL SECURITY;
ALTER TABLE public.direct_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.direct_messages FORCE ROW LEVEL SECURITY;
ALTER TABLE public.campus_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.campus_events FORCE ROW LEVEL SECURITY;
ALTER TABLE public.app_notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_notifications FORCE ROW LEVEL SECURITY;
ALTER TABLE public.user_notification_reads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_notification_reads FORCE ROW LEVEL SECURITY;
ALTER TABLE public.user_activity_notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_activity_notifications FORCE ROW LEVEL SECURITY;
ALTER TABLE public.marketplace_listings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketplace_listings FORCE ROW LEVEL SECURITY;
ALTER TABLE public.tutor_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tutor_profiles FORCE ROW LEVEL SECURITY;
ALTER TABLE public.study_rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.study_rooms FORCE ROW LEVEL SECURITY;
ALTER TABLE public.study_room_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.study_room_members FORCE ROW LEVEL SECURITY;
ALTER TABLE public.shared_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shared_links FORCE ROW LEVEL SECURITY;
ALTER TABLE public.import_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.import_history FORCE ROW LEVEL SECURITY;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_roles FORCE ROW LEVEL SECURITY;
ALTER TABLE public.user_blocks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_blocks FORCE ROW LEVEL SECURITY;
ALTER TABLE public.admin_audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_audit_logs FORCE ROW LEVEL SECURITY;
ALTER TABLE public.system_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.system_settings FORCE ROW LEVEL SECURITY;
-- Drop pilot policies (replaced below; permissive OR would bypass).
DROP POLICY IF EXISTS cd_profiles_own ON public.profiles;
DROP POLICY IF EXISTS cd_subjects_own ON public.subjects;
DROP POLICY IF EXISTS cd_tasks_own ON public.tasks;
-- Explicit owner policy so SECURITY DEFINER helpers work under FORCE
-- even when the migration owner has no BYPASSRLS. Owner already holds
-- DDL rights; this grants nothing to cd_app/cd_runtime/cd_auth.
DO $$ DECLARE tb text; BEGIN
  FOREACH tb IN ARRAY ARRAY['profiles','teachers','terms','subjects','classes','tasks','attendance','grades','class_teachers','subject_teachers','achievements','expenses','goals','notes','classroom_posts','post_comments','post_reactions','post_bookmarks','polls','poll_votes','direct_messages','campus_events','app_notifications','user_notification_reads','user_activity_notifications','marketplace_listings','tutor_profiles','study_rooms','study_room_members','shared_links','import_history','user_roles','user_blocks','admin_audit_logs','system_settings']
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS cd_owner_all ON public.%I', tb);
    EXECUTE format('CREATE POLICY cd_owner_all ON public.%I TO %I USING (true) WITH CHECK (true)', tb, current_user);
  END LOOP;
END $$;

DROP POLICY IF EXISTS cd_profiles_select ON public.profiles;
CREATE POLICY cd_profiles_select ON public.profiles FOR SELECT TO cd_app USING (user_id = cd_private.current_user_id() OR (cd_private.ok() AND cd_private.has_any_role(cd_private.current_user_id(), ARRAY['admin','super_admin']::public.app_role[])));
DROP POLICY IF EXISTS cd_profiles_insert ON public.profiles;
CREATE POLICY cd_profiles_insert ON public.profiles FOR INSERT TO cd_app WITH CHECK (cd_private.ok() AND user_id = cd_private.current_user_id());
DROP POLICY IF EXISTS cd_profiles_update ON public.profiles;
CREATE POLICY cd_profiles_update ON public.profiles FOR UPDATE TO cd_app USING (cd_private.ok() AND user_id = cd_private.current_user_id()) WITH CHECK (cd_private.ok() AND user_id = cd_private.current_user_id());
DROP POLICY IF EXISTS cd_profiles_delete ON public.profiles;
CREATE POLICY cd_profiles_delete ON public.profiles FOR DELETE TO cd_app USING (cd_private.ok() AND user_id = cd_private.current_user_id());
DROP POLICY IF EXISTS cd_teachers_select ON public.teachers;
CREATE POLICY cd_teachers_select ON public.teachers FOR SELECT TO cd_app USING (cd_private.ok() AND user_id = cd_private.current_user_id());
DROP POLICY IF EXISTS cd_teachers_insert ON public.teachers;
CREATE POLICY cd_teachers_insert ON public.teachers FOR INSERT TO cd_app WITH CHECK (cd_private.ok() AND user_id = cd_private.current_user_id());
DROP POLICY IF EXISTS cd_teachers_update ON public.teachers;
CREATE POLICY cd_teachers_update ON public.teachers FOR UPDATE TO cd_app USING (cd_private.ok() AND user_id = cd_private.current_user_id()) WITH CHECK (cd_private.ok() AND user_id = cd_private.current_user_id());
DROP POLICY IF EXISTS cd_teachers_delete ON public.teachers;
CREATE POLICY cd_teachers_delete ON public.teachers FOR DELETE TO cd_app USING (cd_private.ok() AND user_id = cd_private.current_user_id());
DROP POLICY IF EXISTS cd_terms_select ON public.terms;
CREATE POLICY cd_terms_select ON public.terms FOR SELECT TO cd_app USING (cd_private.ok() AND user_id = cd_private.current_user_id());
DROP POLICY IF EXISTS cd_terms_insert ON public.terms;
CREATE POLICY cd_terms_insert ON public.terms FOR INSERT TO cd_app WITH CHECK (cd_private.ok() AND user_id = cd_private.current_user_id());
DROP POLICY IF EXISTS cd_terms_update ON public.terms;
CREATE POLICY cd_terms_update ON public.terms FOR UPDATE TO cd_app USING (cd_private.ok() AND user_id = cd_private.current_user_id()) WITH CHECK (cd_private.ok() AND user_id = cd_private.current_user_id());
DROP POLICY IF EXISTS cd_terms_delete ON public.terms;
CREATE POLICY cd_terms_delete ON public.terms FOR DELETE TO cd_app USING (cd_private.ok() AND user_id = cd_private.current_user_id());
DROP POLICY IF EXISTS cd_subjects_select ON public.subjects;
CREATE POLICY cd_subjects_select ON public.subjects FOR SELECT TO cd_app USING (cd_private.ok() AND user_id = cd_private.current_user_id());
DROP POLICY IF EXISTS cd_subjects_insert ON public.subjects;
CREATE POLICY cd_subjects_insert ON public.subjects FOR INSERT TO cd_app WITH CHECK ((cd_private.ok() AND user_id = cd_private.current_user_id()) AND (teacher_id IS NULL OR (EXISTS (SELECT 1 FROM public.teachers x WHERE x.id = teacher_id AND x.user_id = cd_private.current_user_id()))));
DROP POLICY IF EXISTS cd_subjects_update ON public.subjects;
CREATE POLICY cd_subjects_update ON public.subjects FOR UPDATE TO cd_app USING (cd_private.ok() AND user_id = cd_private.current_user_id()) WITH CHECK ((cd_private.ok() AND user_id = cd_private.current_user_id()) AND (teacher_id IS NULL OR (EXISTS (SELECT 1 FROM public.teachers x WHERE x.id = teacher_id AND x.user_id = cd_private.current_user_id()))));
DROP POLICY IF EXISTS cd_subjects_delete ON public.subjects;
CREATE POLICY cd_subjects_delete ON public.subjects FOR DELETE TO cd_app USING (cd_private.ok() AND user_id = cd_private.current_user_id());
DROP POLICY IF EXISTS cd_classes_select ON public.classes;
CREATE POLICY cd_classes_select ON public.classes FOR SELECT TO cd_app USING (cd_private.ok() AND user_id = cd_private.current_user_id());
DROP POLICY IF EXISTS cd_classes_insert ON public.classes;
CREATE POLICY cd_classes_insert ON public.classes FOR INSERT TO cd_app WITH CHECK ((cd_private.ok() AND user_id = cd_private.current_user_id()) AND (EXISTS (SELECT 1 FROM public.subjects x WHERE x.id = subject_id AND x.user_id = cd_private.current_user_id())));
DROP POLICY IF EXISTS cd_classes_update ON public.classes;
CREATE POLICY cd_classes_update ON public.classes FOR UPDATE TO cd_app USING (cd_private.ok() AND user_id = cd_private.current_user_id()) WITH CHECK ((cd_private.ok() AND user_id = cd_private.current_user_id()) AND (EXISTS (SELECT 1 FROM public.subjects x WHERE x.id = subject_id AND x.user_id = cd_private.current_user_id())));
DROP POLICY IF EXISTS cd_classes_delete ON public.classes;
CREATE POLICY cd_classes_delete ON public.classes FOR DELETE TO cd_app USING (cd_private.ok() AND user_id = cd_private.current_user_id());
DROP POLICY IF EXISTS cd_tasks_select ON public.tasks;
CREATE POLICY cd_tasks_select ON public.tasks FOR SELECT TO cd_app USING (cd_private.ok() AND user_id = cd_private.current_user_id());
DROP POLICY IF EXISTS cd_tasks_insert ON public.tasks;
CREATE POLICY cd_tasks_insert ON public.tasks FOR INSERT TO cd_app WITH CHECK ((cd_private.ok() AND user_id = cd_private.current_user_id()) AND (subject_id IS NULL OR (EXISTS (SELECT 1 FROM public.subjects x WHERE x.id = subject_id AND x.user_id = cd_private.current_user_id()))));
DROP POLICY IF EXISTS cd_tasks_update ON public.tasks;
CREATE POLICY cd_tasks_update ON public.tasks FOR UPDATE TO cd_app USING (cd_private.ok() AND user_id = cd_private.current_user_id()) WITH CHECK ((cd_private.ok() AND user_id = cd_private.current_user_id()) AND (subject_id IS NULL OR (EXISTS (SELECT 1 FROM public.subjects x WHERE x.id = subject_id AND x.user_id = cd_private.current_user_id()))));
DROP POLICY IF EXISTS cd_tasks_delete ON public.tasks;
CREATE POLICY cd_tasks_delete ON public.tasks FOR DELETE TO cd_app USING (cd_private.ok() AND user_id = cd_private.current_user_id());
DROP POLICY IF EXISTS cd_attendance_select ON public.attendance;
CREATE POLICY cd_attendance_select ON public.attendance FOR SELECT TO cd_app USING (cd_private.ok() AND user_id = cd_private.current_user_id());
DROP POLICY IF EXISTS cd_attendance_insert ON public.attendance;
CREATE POLICY cd_attendance_insert ON public.attendance FOR INSERT TO cd_app WITH CHECK ((cd_private.ok() AND user_id = cd_private.current_user_id()) AND (EXISTS (SELECT 1 FROM public.subjects x WHERE x.id = subject_id AND x.user_id = cd_private.current_user_id())) AND (class_id IS NULL OR (EXISTS (SELECT 1 FROM public.classes x WHERE x.id = class_id AND x.user_id = cd_private.current_user_id()))));
DROP POLICY IF EXISTS cd_attendance_update ON public.attendance;
CREATE POLICY cd_attendance_update ON public.attendance FOR UPDATE TO cd_app USING (cd_private.ok() AND user_id = cd_private.current_user_id()) WITH CHECK ((cd_private.ok() AND user_id = cd_private.current_user_id()) AND (EXISTS (SELECT 1 FROM public.subjects x WHERE x.id = subject_id AND x.user_id = cd_private.current_user_id())) AND (class_id IS NULL OR (EXISTS (SELECT 1 FROM public.classes x WHERE x.id = class_id AND x.user_id = cd_private.current_user_id()))));
DROP POLICY IF EXISTS cd_attendance_delete ON public.attendance;
CREATE POLICY cd_attendance_delete ON public.attendance FOR DELETE TO cd_app USING (cd_private.ok() AND user_id = cd_private.current_user_id());
DROP POLICY IF EXISTS cd_grades_select ON public.grades;
CREATE POLICY cd_grades_select ON public.grades FOR SELECT TO cd_app USING (cd_private.ok() AND user_id = cd_private.current_user_id());
DROP POLICY IF EXISTS cd_grades_insert ON public.grades;
CREATE POLICY cd_grades_insert ON public.grades FOR INSERT TO cd_app WITH CHECK ((cd_private.ok() AND user_id = cd_private.current_user_id()) AND (EXISTS (SELECT 1 FROM public.subjects x WHERE x.id = subject_id AND x.user_id = cd_private.current_user_id())) AND (EXISTS (SELECT 1 FROM public.terms x WHERE x.id = term_id AND x.user_id = cd_private.current_user_id())));
DROP POLICY IF EXISTS cd_grades_update ON public.grades;
CREATE POLICY cd_grades_update ON public.grades FOR UPDATE TO cd_app USING (cd_private.ok() AND user_id = cd_private.current_user_id()) WITH CHECK ((cd_private.ok() AND user_id = cd_private.current_user_id()) AND (EXISTS (SELECT 1 FROM public.subjects x WHERE x.id = subject_id AND x.user_id = cd_private.current_user_id())) AND (EXISTS (SELECT 1 FROM public.terms x WHERE x.id = term_id AND x.user_id = cd_private.current_user_id())));
DROP POLICY IF EXISTS cd_grades_delete ON public.grades;
CREATE POLICY cd_grades_delete ON public.grades FOR DELETE TO cd_app USING (cd_private.ok() AND user_id = cd_private.current_user_id());
DROP POLICY IF EXISTS cd_class_teachers_select ON public.class_teachers;
CREATE POLICY cd_class_teachers_select ON public.class_teachers FOR SELECT TO cd_app USING (cd_private.ok() AND user_id = cd_private.current_user_id());
DROP POLICY IF EXISTS cd_class_teachers_insert ON public.class_teachers;
CREATE POLICY cd_class_teachers_insert ON public.class_teachers FOR INSERT TO cd_app WITH CHECK ((cd_private.ok() AND user_id = cd_private.current_user_id()) AND (EXISTS (SELECT 1 FROM public.classes x WHERE x.id = class_id AND x.user_id = cd_private.current_user_id())) AND (EXISTS (SELECT 1 FROM public.teachers x WHERE x.id = teacher_id AND x.user_id = cd_private.current_user_id())));
DROP POLICY IF EXISTS cd_class_teachers_update ON public.class_teachers;
CREATE POLICY cd_class_teachers_update ON public.class_teachers FOR UPDATE TO cd_app USING (cd_private.ok() AND user_id = cd_private.current_user_id()) WITH CHECK ((cd_private.ok() AND user_id = cd_private.current_user_id()) AND (EXISTS (SELECT 1 FROM public.classes x WHERE x.id = class_id AND x.user_id = cd_private.current_user_id())) AND (EXISTS (SELECT 1 FROM public.teachers x WHERE x.id = teacher_id AND x.user_id = cd_private.current_user_id())));
DROP POLICY IF EXISTS cd_class_teachers_delete ON public.class_teachers;
CREATE POLICY cd_class_teachers_delete ON public.class_teachers FOR DELETE TO cd_app USING (cd_private.ok() AND user_id = cd_private.current_user_id());
DROP POLICY IF EXISTS cd_subject_teachers_select ON public.subject_teachers;
CREATE POLICY cd_subject_teachers_select ON public.subject_teachers FOR SELECT TO cd_app USING (cd_private.ok() AND user_id = cd_private.current_user_id());
DROP POLICY IF EXISTS cd_subject_teachers_insert ON public.subject_teachers;
CREATE POLICY cd_subject_teachers_insert ON public.subject_teachers FOR INSERT TO cd_app WITH CHECK ((cd_private.ok() AND user_id = cd_private.current_user_id()) AND (EXISTS (SELECT 1 FROM public.subjects x WHERE x.id = subject_id AND x.user_id = cd_private.current_user_id())) AND (EXISTS (SELECT 1 FROM public.teachers x WHERE x.id = teacher_id AND x.user_id = cd_private.current_user_id())));
DROP POLICY IF EXISTS cd_subject_teachers_update ON public.subject_teachers;
CREATE POLICY cd_subject_teachers_update ON public.subject_teachers FOR UPDATE TO cd_app USING (cd_private.ok() AND user_id = cd_private.current_user_id()) WITH CHECK ((cd_private.ok() AND user_id = cd_private.current_user_id()) AND (EXISTS (SELECT 1 FROM public.subjects x WHERE x.id = subject_id AND x.user_id = cd_private.current_user_id())) AND (EXISTS (SELECT 1 FROM public.teachers x WHERE x.id = teacher_id AND x.user_id = cd_private.current_user_id())));
DROP POLICY IF EXISTS cd_subject_teachers_delete ON public.subject_teachers;
CREATE POLICY cd_subject_teachers_delete ON public.subject_teachers FOR DELETE TO cd_app USING (cd_private.ok() AND user_id = cd_private.current_user_id());
DROP POLICY IF EXISTS cd_achievements_select ON public.achievements;
CREATE POLICY cd_achievements_select ON public.achievements FOR SELECT TO cd_app USING (cd_private.ok() AND user_id = cd_private.current_user_id());
DROP POLICY IF EXISTS cd_achievements_insert ON public.achievements;
CREATE POLICY cd_achievements_insert ON public.achievements FOR INSERT TO cd_app WITH CHECK (cd_private.ok() AND user_id = cd_private.current_user_id());
DROP POLICY IF EXISTS cd_expenses_select ON public.expenses;
CREATE POLICY cd_expenses_select ON public.expenses FOR SELECT TO cd_app USING (cd_private.ok() AND user_id = cd_private.current_user_id());
DROP POLICY IF EXISTS cd_expenses_insert ON public.expenses;
CREATE POLICY cd_expenses_insert ON public.expenses FOR INSERT TO cd_app WITH CHECK (cd_private.ok() AND user_id = cd_private.current_user_id());
DROP POLICY IF EXISTS cd_expenses_update ON public.expenses;
CREATE POLICY cd_expenses_update ON public.expenses FOR UPDATE TO cd_app USING (cd_private.ok() AND user_id = cd_private.current_user_id()) WITH CHECK (cd_private.ok() AND user_id = cd_private.current_user_id());
DROP POLICY IF EXISTS cd_expenses_delete ON public.expenses;
CREATE POLICY cd_expenses_delete ON public.expenses FOR DELETE TO cd_app USING (cd_private.ok() AND user_id = cd_private.current_user_id());
DROP POLICY IF EXISTS cd_goals_select ON public.goals;
CREATE POLICY cd_goals_select ON public.goals FOR SELECT TO cd_app USING (cd_private.ok() AND user_id = cd_private.current_user_id());
DROP POLICY IF EXISTS cd_goals_insert ON public.goals;
CREATE POLICY cd_goals_insert ON public.goals FOR INSERT TO cd_app WITH CHECK (cd_private.ok() AND user_id = cd_private.current_user_id());
DROP POLICY IF EXISTS cd_goals_update ON public.goals;
CREATE POLICY cd_goals_update ON public.goals FOR UPDATE TO cd_app USING (cd_private.ok() AND user_id = cd_private.current_user_id()) WITH CHECK (cd_private.ok() AND user_id = cd_private.current_user_id());
DROP POLICY IF EXISTS cd_goals_delete ON public.goals;
CREATE POLICY cd_goals_delete ON public.goals FOR DELETE TO cd_app USING (cd_private.ok() AND user_id = cd_private.current_user_id());
DROP POLICY IF EXISTS cd_notes_select ON public.notes;
CREATE POLICY cd_notes_select ON public.notes FOR SELECT TO cd_app USING (cd_private.ok() AND user_id = cd_private.current_user_id());
DROP POLICY IF EXISTS cd_notes_insert ON public.notes;
CREATE POLICY cd_notes_insert ON public.notes FOR INSERT TO cd_app WITH CHECK (cd_private.ok() AND user_id = cd_private.current_user_id());
DROP POLICY IF EXISTS cd_notes_update ON public.notes;
CREATE POLICY cd_notes_update ON public.notes FOR UPDATE TO cd_app USING (cd_private.ok() AND user_id = cd_private.current_user_id()) WITH CHECK (cd_private.ok() AND user_id = cd_private.current_user_id());
DROP POLICY IF EXISTS cd_notes_delete ON public.notes;
CREATE POLICY cd_notes_delete ON public.notes FOR DELETE TO cd_app USING (cd_private.ok() AND user_id = cd_private.current_user_id());
DROP POLICY IF EXISTS cd_classroom_posts_select ON public.classroom_posts;
-- Inline row-column form (not can_view_post(id)): the function
-- re-queries the table under the statement snapshot, so it cannot
-- see a just-inserted row and INSERT ... RETURNING always failed
-- RLS for the author (Stage 1.9 G15 coverage finding). Semantics
-- identical to cd_private.can_view_post.
CREATE POLICY cd_classroom_posts_select ON public.classroom_posts FOR SELECT TO cd_app USING (cd_private.ok() AND (user_id = cd_private.current_user_id() OR cd_private.has_any_role(cd_private.current_user_id(), ARRAY['cr','admin','super_admin']::public.app_role[]) OR (is_published AND visibility = 'everyone' AND (faculty IS NULL OR faculty::text = cd_private.current_faculty()) AND (semester IS NULL OR semester = cd_private.current_semester()))));
DROP POLICY IF EXISTS cd_classroom_posts_insert ON public.classroom_posts;
CREATE POLICY cd_classroom_posts_insert ON public.classroom_posts FOR INSERT TO cd_app WITH CHECK (cd_private.ok() AND user_id = cd_private.current_user_id());
DROP POLICY IF EXISTS cd_classroom_posts_update ON public.classroom_posts;
CREATE POLICY cd_classroom_posts_update ON public.classroom_posts FOR UPDATE TO cd_app USING ((cd_private.ok() AND user_id = cd_private.current_user_id()) OR (cd_private.ok() AND cd_private.has_any_role(cd_private.current_user_id(), ARRAY['cr','admin','super_admin']::public.app_role[]))) WITH CHECK ((cd_private.ok() AND user_id = cd_private.current_user_id()) OR (cd_private.ok() AND cd_private.has_any_role(cd_private.current_user_id(), ARRAY['cr','admin','super_admin']::public.app_role[])));
DROP POLICY IF EXISTS cd_classroom_posts_delete ON public.classroom_posts;
CREATE POLICY cd_classroom_posts_delete ON public.classroom_posts FOR DELETE TO cd_app USING ((cd_private.ok() AND user_id = cd_private.current_user_id()) OR (cd_private.ok() AND cd_private.has_any_role(cd_private.current_user_id(), ARRAY['cr','admin','super_admin']::public.app_role[])));
DROP POLICY IF EXISTS cd_post_comments_select ON public.post_comments;
CREATE POLICY cd_post_comments_select ON public.post_comments FOR SELECT TO cd_app USING (cd_private.can_view_post(post_id));
DROP POLICY IF EXISTS cd_post_comments_insert ON public.post_comments;
CREATE POLICY cd_post_comments_insert ON public.post_comments FOR INSERT TO cd_app WITH CHECK ((cd_private.ok() AND user_id = cd_private.current_user_id()) AND cd_private.can_view_post(post_id));
DROP POLICY IF EXISTS cd_post_comments_update ON public.post_comments;
CREATE POLICY cd_post_comments_update ON public.post_comments FOR UPDATE TO cd_app USING ((cd_private.ok() AND user_id = cd_private.current_user_id()) OR (cd_private.ok() AND cd_private.has_any_role(cd_private.current_user_id(), ARRAY['cr','admin','super_admin']::public.app_role[]))) WITH CHECK ((cd_private.ok() AND user_id = cd_private.current_user_id()) OR (cd_private.ok() AND cd_private.has_any_role(cd_private.current_user_id(), ARRAY['cr','admin','super_admin']::public.app_role[])));
DROP POLICY IF EXISTS cd_post_comments_delete ON public.post_comments;
CREATE POLICY cd_post_comments_delete ON public.post_comments FOR DELETE TO cd_app USING ((cd_private.ok() AND user_id = cd_private.current_user_id()) OR (cd_private.ok() AND cd_private.has_any_role(cd_private.current_user_id(), ARRAY['cr','admin','super_admin']::public.app_role[])));
DROP POLICY IF EXISTS cd_post_reactions_select ON public.post_reactions;
CREATE POLICY cd_post_reactions_select ON public.post_reactions FOR SELECT TO cd_app USING (cd_private.can_view_post(post_id));
DROP POLICY IF EXISTS cd_post_reactions_insert ON public.post_reactions;
CREATE POLICY cd_post_reactions_insert ON public.post_reactions FOR INSERT TO cd_app WITH CHECK ((cd_private.ok() AND user_id = cd_private.current_user_id()) AND cd_private.can_view_post(post_id));
DROP POLICY IF EXISTS cd_post_reactions_delete ON public.post_reactions;
CREATE POLICY cd_post_reactions_delete ON public.post_reactions FOR DELETE TO cd_app USING (cd_private.ok() AND user_id = cd_private.current_user_id());
DROP POLICY IF EXISTS cd_post_bookmarks_select ON public.post_bookmarks;
CREATE POLICY cd_post_bookmarks_select ON public.post_bookmarks FOR SELECT TO cd_app USING (cd_private.ok() AND user_id = cd_private.current_user_id());
DROP POLICY IF EXISTS cd_post_bookmarks_insert ON public.post_bookmarks;
CREATE POLICY cd_post_bookmarks_insert ON public.post_bookmarks FOR INSERT TO cd_app WITH CHECK ((cd_private.ok() AND user_id = cd_private.current_user_id()) AND cd_private.can_view_post(post_id));
DROP POLICY IF EXISTS cd_post_bookmarks_delete ON public.post_bookmarks;
CREATE POLICY cd_post_bookmarks_delete ON public.post_bookmarks FOR DELETE TO cd_app USING (cd_private.ok() AND user_id = cd_private.current_user_id());
DROP POLICY IF EXISTS cd_polls_select ON public.polls;
CREATE POLICY cd_polls_select ON public.polls FOR SELECT TO cd_app USING (cd_private.ok());
DROP POLICY IF EXISTS cd_polls_insert ON public.polls;
CREATE POLICY cd_polls_insert ON public.polls FOR INSERT TO cd_app WITH CHECK (cd_private.ok() AND user_id = cd_private.current_user_id());
DROP POLICY IF EXISTS cd_polls_update ON public.polls;
CREATE POLICY cd_polls_update ON public.polls FOR UPDATE TO cd_app USING (cd_private.ok() AND user_id = cd_private.current_user_id()) WITH CHECK (cd_private.ok() AND user_id = cd_private.current_user_id());
DROP POLICY IF EXISTS cd_polls_delete ON public.polls;
CREATE POLICY cd_polls_delete ON public.polls FOR DELETE TO cd_app USING ((cd_private.ok() AND user_id = cd_private.current_user_id()) OR (cd_private.ok() AND cd_private.has_any_role(cd_private.current_user_id(), ARRAY['cr','admin','super_admin']::public.app_role[])));
DROP POLICY IF EXISTS cd_poll_votes_select ON public.poll_votes;
CREATE POLICY cd_poll_votes_select ON public.poll_votes FOR SELECT TO cd_app USING ((cd_private.ok() AND voter_id = cd_private.current_user_id()) OR (cd_private.ok() AND EXISTS (SELECT 1 FROM public.polls x WHERE x.id = poll_id AND x.user_id = cd_private.current_user_id())));
DROP POLICY IF EXISTS cd_poll_votes_insert ON public.poll_votes;
CREATE POLICY cd_poll_votes_insert ON public.poll_votes FOR INSERT TO cd_app WITH CHECK ((cd_private.ok() AND voter_id = cd_private.current_user_id()) AND EXISTS (SELECT 1 FROM public.polls x WHERE x.id = poll_id));
DROP POLICY IF EXISTS cd_direct_messages_select ON public.direct_messages;
CREATE POLICY cd_direct_messages_select ON public.direct_messages FOR SELECT TO cd_app USING (cd_private.ok() AND (sender_id = cd_private.current_user_id() OR receiver_id = cd_private.current_user_id()));
DROP POLICY IF EXISTS cd_direct_messages_insert ON public.direct_messages;
CREATE POLICY cd_direct_messages_insert ON public.direct_messages FOR INSERT TO cd_app WITH CHECK (cd_private.ok() AND sender_id = cd_private.current_user_id());
DROP POLICY IF EXISTS cd_direct_messages_update ON public.direct_messages;
CREATE POLICY cd_direct_messages_update ON public.direct_messages FOR UPDATE TO cd_app USING (cd_private.ok() AND receiver_id = cd_private.current_user_id()) WITH CHECK (cd_private.ok() AND receiver_id = cd_private.current_user_id());
DROP POLICY IF EXISTS cd_direct_messages_delete ON public.direct_messages;
CREATE POLICY cd_direct_messages_delete ON public.direct_messages FOR DELETE TO cd_app USING (cd_private.ok() AND (sender_id = cd_private.current_user_id() OR receiver_id = cd_private.current_user_id()));
DROP POLICY IF EXISTS cd_campus_events_select ON public.campus_events;
CREATE POLICY cd_campus_events_select ON public.campus_events FOR SELECT TO cd_app USING (cd_private.ok() AND (is_global OR faculty IS NULL OR faculty = cd_private.current_faculty() OR created_by = cd_private.current_user_id() OR (cd_private.ok() AND cd_private.has_any_role(cd_private.current_user_id(), ARRAY['cr','admin','super_admin']::public.app_role[]))));
DROP POLICY IF EXISTS cd_campus_events_insert ON public.campus_events;
CREATE POLICY cd_campus_events_insert ON public.campus_events FOR INSERT TO cd_app WITH CHECK ((cd_private.ok() AND cd_private.has_any_role(cd_private.current_user_id(), ARRAY['cr','admin','super_admin']::public.app_role[])) AND created_by = cd_private.current_user_id());
DROP POLICY IF EXISTS cd_campus_events_update ON public.campus_events;
CREATE POLICY cd_campus_events_update ON public.campus_events FOR UPDATE TO cd_app USING ((cd_private.ok() AND created_by = cd_private.current_user_id()) OR (cd_private.ok() AND cd_private.has_any_role(cd_private.current_user_id(), ARRAY['admin','super_admin']::public.app_role[]))) WITH CHECK ((cd_private.ok() AND created_by = cd_private.current_user_id()) OR (cd_private.ok() AND cd_private.has_any_role(cd_private.current_user_id(), ARRAY['admin','super_admin']::public.app_role[])));
DROP POLICY IF EXISTS cd_campus_events_delete ON public.campus_events;
CREATE POLICY cd_campus_events_delete ON public.campus_events FOR DELETE TO cd_app USING ((cd_private.ok() AND created_by = cd_private.current_user_id()) OR (cd_private.ok() AND cd_private.has_any_role(cd_private.current_user_id(), ARRAY['admin','super_admin']::public.app_role[])));
DROP POLICY IF EXISTS cd_app_notifications_select ON public.app_notifications;
CREATE POLICY cd_app_notifications_select ON public.app_notifications FOR SELECT TO cd_app USING ((cd_private.ok() AND is_active) OR (cd_private.ok() AND cd_private.has_any_role(cd_private.current_user_id(), ARRAY['cr','admin','super_admin']::public.app_role[])));
DROP POLICY IF EXISTS cd_app_notifications_insert ON public.app_notifications;
CREATE POLICY cd_app_notifications_insert ON public.app_notifications FOR INSERT TO cd_app WITH CHECK ((cd_private.ok() AND cd_private.has_any_role(cd_private.current_user_id(), ARRAY['cr','admin','super_admin']::public.app_role[])) AND created_by = cd_private.current_user_id());
DROP POLICY IF EXISTS cd_app_notifications_update ON public.app_notifications;
CREATE POLICY cd_app_notifications_update ON public.app_notifications FOR UPDATE TO cd_app USING (cd_private.ok() AND cd_private.has_any_role(cd_private.current_user_id(), ARRAY['cr','admin','super_admin']::public.app_role[])) WITH CHECK (cd_private.ok() AND cd_private.has_any_role(cd_private.current_user_id(), ARRAY['cr','admin','super_admin']::public.app_role[]));
DROP POLICY IF EXISTS cd_app_notifications_delete ON public.app_notifications;
CREATE POLICY cd_app_notifications_delete ON public.app_notifications FOR DELETE TO cd_app USING (cd_private.ok() AND cd_private.has_any_role(cd_private.current_user_id(), ARRAY['cr','admin','super_admin']::public.app_role[]));
DROP POLICY IF EXISTS cd_user_notification_reads_select ON public.user_notification_reads;
CREATE POLICY cd_user_notification_reads_select ON public.user_notification_reads FOR SELECT TO cd_app USING (cd_private.ok() AND user_id = cd_private.current_user_id());
DROP POLICY IF EXISTS cd_user_notification_reads_insert ON public.user_notification_reads;
CREATE POLICY cd_user_notification_reads_insert ON public.user_notification_reads FOR INSERT TO cd_app WITH CHECK ((cd_private.ok() AND user_id = cd_private.current_user_id()) AND EXISTS (SELECT 1 FROM public.app_notifications x WHERE x.id = notification_id));
DROP POLICY IF EXISTS cd_user_notification_reads_update ON public.user_notification_reads;
CREATE POLICY cd_user_notification_reads_update ON public.user_notification_reads FOR UPDATE TO cd_app USING (cd_private.ok() AND user_id = cd_private.current_user_id()) WITH CHECK (cd_private.ok() AND user_id = cd_private.current_user_id());
DROP POLICY IF EXISTS cd_user_activity_notifications_select ON public.user_activity_notifications;
CREATE POLICY cd_user_activity_notifications_select ON public.user_activity_notifications FOR SELECT TO cd_app USING (cd_private.ok() AND user_id = cd_private.current_user_id());
DROP POLICY IF EXISTS cd_user_activity_notifications_update ON public.user_activity_notifications;
CREATE POLICY cd_user_activity_notifications_update ON public.user_activity_notifications FOR UPDATE TO cd_app USING (cd_private.ok() AND user_id = cd_private.current_user_id()) WITH CHECK (cd_private.ok() AND user_id = cd_private.current_user_id());
DROP POLICY IF EXISTS cd_marketplace_listings_select ON public.marketplace_listings;
CREATE POLICY cd_marketplace_listings_select ON public.marketplace_listings FOR SELECT TO cd_app USING (cd_private.ok() AND (status = 'active' OR user_id = cd_private.current_user_id()));
DROP POLICY IF EXISTS cd_marketplace_listings_insert ON public.marketplace_listings;
CREATE POLICY cd_marketplace_listings_insert ON public.marketplace_listings FOR INSERT TO cd_app WITH CHECK (cd_private.ok() AND user_id = cd_private.current_user_id());
DROP POLICY IF EXISTS cd_marketplace_listings_update ON public.marketplace_listings;
CREATE POLICY cd_marketplace_listings_update ON public.marketplace_listings FOR UPDATE TO cd_app USING (cd_private.ok() AND user_id = cd_private.current_user_id()) WITH CHECK (cd_private.ok() AND user_id = cd_private.current_user_id());
DROP POLICY IF EXISTS cd_marketplace_listings_delete ON public.marketplace_listings;
CREATE POLICY cd_marketplace_listings_delete ON public.marketplace_listings FOR DELETE TO cd_app USING (cd_private.ok() AND user_id = cd_private.current_user_id());
DROP POLICY IF EXISTS cd_tutor_profiles_select ON public.tutor_profiles;
CREATE POLICY cd_tutor_profiles_select ON public.tutor_profiles FOR SELECT TO cd_app USING ((cd_private.ok() AND user_id = cd_private.current_user_id()) OR (cd_private.ok() AND is_active));
DROP POLICY IF EXISTS cd_tutor_profiles_insert ON public.tutor_profiles;
CREATE POLICY cd_tutor_profiles_insert ON public.tutor_profiles FOR INSERT TO cd_app WITH CHECK (cd_private.ok() AND user_id = cd_private.current_user_id());
DROP POLICY IF EXISTS cd_tutor_profiles_update ON public.tutor_profiles;
CREATE POLICY cd_tutor_profiles_update ON public.tutor_profiles FOR UPDATE TO cd_app USING (cd_private.ok() AND user_id = cd_private.current_user_id()) WITH CHECK (cd_private.ok() AND user_id = cd_private.current_user_id());
DROP POLICY IF EXISTS cd_tutor_profiles_delete ON public.tutor_profiles;
CREATE POLICY cd_tutor_profiles_delete ON public.tutor_profiles FOR DELETE TO cd_app USING (cd_private.ok() AND user_id = cd_private.current_user_id());
DROP POLICY IF EXISTS cd_study_rooms_select ON public.study_rooms;
CREATE POLICY cd_study_rooms_select ON public.study_rooms FOR SELECT TO cd_app USING (cd_private.ok() AND created_by = cd_private.current_user_id());
DROP POLICY IF EXISTS cd_study_rooms_insert ON public.study_rooms;
CREATE POLICY cd_study_rooms_insert ON public.study_rooms FOR INSERT TO cd_app WITH CHECK (cd_private.ok() AND created_by = cd_private.current_user_id());
DROP POLICY IF EXISTS cd_study_rooms_update ON public.study_rooms;
CREATE POLICY cd_study_rooms_update ON public.study_rooms FOR UPDATE TO cd_app USING (cd_private.ok() AND created_by = cd_private.current_user_id()) WITH CHECK (cd_private.ok() AND created_by = cd_private.current_user_id());
DROP POLICY IF EXISTS cd_study_rooms_delete ON public.study_rooms;
CREATE POLICY cd_study_rooms_delete ON public.study_rooms FOR DELETE TO cd_app USING (cd_private.ok() AND created_by = cd_private.current_user_id());
DROP POLICY IF EXISTS cd_study_room_members_select ON public.study_room_members;
CREATE POLICY cd_study_room_members_select ON public.study_room_members FOR SELECT TO cd_app USING (cd_private.ok() AND (user_id = cd_private.current_user_id() OR (EXISTS (SELECT 1 FROM public.study_rooms x WHERE x.id = room_id AND x.created_by = cd_private.current_user_id()))));
DROP POLICY IF EXISTS cd_study_room_members_insert ON public.study_room_members;
CREATE POLICY cd_study_room_members_insert ON public.study_room_members FOR INSERT TO cd_app WITH CHECK (cd_private.ok() AND (EXISTS (SELECT 1 FROM public.study_rooms x WHERE x.id = room_id AND x.created_by = cd_private.current_user_id())));
DROP POLICY IF EXISTS cd_study_room_members_update ON public.study_room_members;
CREATE POLICY cd_study_room_members_update ON public.study_room_members FOR UPDATE TO cd_app USING (cd_private.ok() AND (EXISTS (SELECT 1 FROM public.study_rooms x WHERE x.id = room_id AND x.created_by = cd_private.current_user_id()))) WITH CHECK (cd_private.ok() AND (EXISTS (SELECT 1 FROM public.study_rooms x WHERE x.id = room_id AND x.created_by = cd_private.current_user_id())));
DROP POLICY IF EXISTS cd_study_room_members_delete ON public.study_room_members;
CREATE POLICY cd_study_room_members_delete ON public.study_room_members FOR DELETE TO cd_app USING (cd_private.ok() AND (user_id = cd_private.current_user_id() OR (EXISTS (SELECT 1 FROM public.study_rooms x WHERE x.id = room_id AND x.created_by = cd_private.current_user_id()))));
DROP POLICY IF EXISTS cd_shared_links_select ON public.shared_links;
CREATE POLICY cd_shared_links_select ON public.shared_links FOR SELECT TO cd_app USING (cd_private.ok() AND user_id = cd_private.current_user_id());
DROP POLICY IF EXISTS cd_shared_links_insert ON public.shared_links;
CREATE POLICY cd_shared_links_insert ON public.shared_links FOR INSERT TO cd_app WITH CHECK (cd_private.ok() AND user_id = cd_private.current_user_id());
DROP POLICY IF EXISTS cd_shared_links_update ON public.shared_links;
CREATE POLICY cd_shared_links_update ON public.shared_links FOR UPDATE TO cd_app USING (cd_private.ok() AND user_id = cd_private.current_user_id()) WITH CHECK (cd_private.ok() AND user_id = cd_private.current_user_id());
DROP POLICY IF EXISTS cd_shared_links_delete ON public.shared_links;
CREATE POLICY cd_shared_links_delete ON public.shared_links FOR DELETE TO cd_app USING (cd_private.ok() AND user_id = cd_private.current_user_id());
DROP POLICY IF EXISTS cd_import_history_select ON public.import_history;
CREATE POLICY cd_import_history_select ON public.import_history FOR SELECT TO cd_app USING (cd_private.ok() AND user_id = cd_private.current_user_id());
DROP POLICY IF EXISTS cd_import_history_insert ON public.import_history;
CREATE POLICY cd_import_history_insert ON public.import_history FOR INSERT TO cd_app WITH CHECK ((cd_private.ok() AND user_id = cd_private.current_user_id()) AND cd_private.shared_link_exists(shared_link_id));
DROP POLICY IF EXISTS cd_user_roles_select ON public.user_roles;
CREATE POLICY cd_user_roles_select ON public.user_roles FOR SELECT TO cd_app USING ((cd_private.ok() AND user_id = cd_private.current_user_id()) OR (cd_private.ok() AND cd_private.has_any_role(cd_private.current_user_id(), ARRAY['admin','super_admin']::public.app_role[])));
DROP POLICY IF EXISTS cd_user_roles_insert ON public.user_roles;
CREATE POLICY cd_user_roles_insert ON public.user_roles FOR INSERT TO cd_app WITH CHECK ((cd_private.ok() AND cd_private.has_any_role(cd_private.current_user_id(), ARRAY['admin','super_admin']::public.app_role[])) AND (role <> 'super_admin' OR (cd_private.ok() AND cd_private.has_role(cd_private.current_user_id(), 'super_admin'))));
DROP POLICY IF EXISTS cd_user_roles_update ON public.user_roles;
CREATE POLICY cd_user_roles_update ON public.user_roles FOR UPDATE TO cd_app USING ((cd_private.ok() AND cd_private.has_any_role(cd_private.current_user_id(), ARRAY['admin','super_admin']::public.app_role[])) AND (role <> 'super_admin' OR (cd_private.ok() AND cd_private.has_role(cd_private.current_user_id(), 'super_admin')))) WITH CHECK ((cd_private.ok() AND cd_private.has_any_role(cd_private.current_user_id(), ARRAY['admin','super_admin']::public.app_role[])) AND (role <> 'super_admin' OR (cd_private.ok() AND cd_private.has_role(cd_private.current_user_id(), 'super_admin'))));
DROP POLICY IF EXISTS cd_user_roles_delete ON public.user_roles;
CREATE POLICY cd_user_roles_delete ON public.user_roles FOR DELETE TO cd_app USING ((cd_private.ok() AND cd_private.has_any_role(cd_private.current_user_id(), ARRAY['admin','super_admin']::public.app_role[])) AND (role <> 'super_admin' OR (cd_private.ok() AND cd_private.has_role(cd_private.current_user_id(), 'super_admin'))));
DROP POLICY IF EXISTS cd_user_blocks_select ON public.user_blocks;
CREATE POLICY cd_user_blocks_select ON public.user_blocks FOR SELECT TO cd_app USING (cd_private.ok() AND cd_private.has_any_role(cd_private.current_user_id(), ARRAY['admin','super_admin']::public.app_role[]));
DROP POLICY IF EXISTS cd_user_blocks_insert ON public.user_blocks;
CREATE POLICY cd_user_blocks_insert ON public.user_blocks FOR INSERT TO cd_app WITH CHECK ((cd_private.ok() AND cd_private.has_any_role(cd_private.current_user_id(), ARRAY['admin','super_admin']::public.app_role[])) AND blocked_by = cd_private.current_user_id());
DROP POLICY IF EXISTS cd_user_blocks_update ON public.user_blocks;
CREATE POLICY cd_user_blocks_update ON public.user_blocks FOR UPDATE TO cd_app USING (cd_private.ok() AND cd_private.has_any_role(cd_private.current_user_id(), ARRAY['admin','super_admin']::public.app_role[])) WITH CHECK (cd_private.ok() AND cd_private.has_any_role(cd_private.current_user_id(), ARRAY['admin','super_admin']::public.app_role[]));
DROP POLICY IF EXISTS cd_admin_audit_logs_select ON public.admin_audit_logs;
CREATE POLICY cd_admin_audit_logs_select ON public.admin_audit_logs FOR SELECT TO cd_app USING (cd_private.ok() AND cd_private.has_any_role(cd_private.current_user_id(), ARRAY['admin','super_admin']::public.app_role[]));
DROP POLICY IF EXISTS cd_admin_audit_logs_insert ON public.admin_audit_logs;
CREATE POLICY cd_admin_audit_logs_insert ON public.admin_audit_logs FOR INSERT TO cd_app WITH CHECK ((cd_private.ok() AND cd_private.has_any_role(cd_private.current_user_id(), ARRAY['admin','super_admin']::public.app_role[])) AND admin_id = cd_private.current_user_id());
DROP POLICY IF EXISTS cd_system_settings_select ON public.system_settings;
CREATE POLICY cd_system_settings_select ON public.system_settings FOR SELECT TO cd_app USING (cd_private.ok() AND cd_private.has_any_role(cd_private.current_user_id(), ARRAY['admin','super_admin']::public.app_role[]));
DROP POLICY IF EXISTS cd_system_settings_insert ON public.system_settings;
CREATE POLICY cd_system_settings_insert ON public.system_settings FOR INSERT TO cd_app WITH CHECK (cd_private.ok() AND cd_private.has_role(cd_private.current_user_id(), 'super_admin'));
DROP POLICY IF EXISTS cd_system_settings_update ON public.system_settings;
CREATE POLICY cd_system_settings_update ON public.system_settings FOR UPDATE TO cd_app USING (cd_private.ok() AND cd_private.has_any_role(cd_private.current_user_id(), ARRAY['admin','super_admin']::public.app_role[])) WITH CHECK ((cd_private.ok() AND cd_private.has_any_role(cd_private.current_user_id(), ARRAY['admin','super_admin']::public.app_role[])) AND updated_by = cd_private.current_user_id());

-- Minimum grants to cd_app (cd_runtime inherits). No grant = no op.
REVOKE ALL ON public.profiles FROM PUBLIC, cd_app, cd_runtime, cd_auth;
GRANT SELECT, INSERT, DELETE ON public.profiles TO cd_app;
GRANT UPDATE (avatar_url, bio, blood_group, class_alert_minutes, class_id, default_class_duration, email, faculty, grading_system, headline, last_visit_date, location, name, primary_color, profile_setup_completed, reg_number, semester, show_achievements, show_bio, show_blood_group, show_class_id, show_email, show_faculty, show_headline, show_location, show_reg_number, show_semester, show_skills, show_social_links, show_stats, show_weekends, skills, social_links, start_of_week, theme, total_visits, updated_at, username, visit_streak) ON public.profiles TO cd_app;
REVOKE ALL ON public.teachers FROM PUBLIC, cd_app, cd_runtime, cd_auth;
GRANT SELECT, INSERT, DELETE ON public.teachers TO cd_app;
GRANT UPDATE (address, email, first_name, last_name, office_hours, phone, updated_at, website) ON public.teachers TO cd_app;
REVOKE ALL ON public.terms FROM PUBLIC, cd_app, cd_runtime, cd_auth;
GRANT SELECT, INSERT, DELETE ON public.terms TO cd_app;
GRANT UPDATE (end_date, name, start_date, updated_at) ON public.terms TO cd_app;
REVOKE ALL ON public.subjects FROM PUBLIC, cd_app, cd_runtime, cd_auth;
GRANT SELECT, INSERT, DELETE ON public.subjects TO cd_app;
GRANT UPDATE (color, icon, name, room, teacher_id, updated_at) ON public.subjects TO cd_app;
REVOKE ALL ON public.classes FROM PUBLIC, cd_app, cd_runtime, cd_auth;
GRANT SELECT, INSERT, DELETE ON public.classes TO cd_app;
GRANT UPDATE (day, end_time, notes, recurrence, room, start_time, subject_id, type, updated_at) ON public.classes TO cd_app;
REVOKE ALL ON public.tasks FROM PUBLIC, cd_app, cd_runtime, cd_auth;
GRANT SELECT, INSERT, DELETE ON public.tasks TO cd_app;
GRANT UPDATE (attachments, due_date, due_time, is_completed, notes, priority, recurrence_rule, subject_id, submission_status, subtasks, title, type, updated_at) ON public.tasks TO cd_app;
REVOKE ALL ON public.attendance FROM PUBLIC, cd_app, cd_runtime, cd_auth;
GRANT SELECT, INSERT, DELETE ON public.attendance TO cd_app;
GRANT UPDATE (class_id, date, excused, notes, status, subject_id, updated_at) ON public.attendance TO cd_app;
REVOKE ALL ON public.grades FROM PUBLIC, cd_app, cd_runtime, cd_auth;
GRANT SELECT, INSERT, DELETE ON public.grades TO cd_app;
GRANT UPDATE (date, max_score, notes, subject_id, term_id, type, updated_at, value, weight) ON public.grades TO cd_app;
REVOKE ALL ON public.class_teachers FROM PUBLIC, cd_app, cd_runtime, cd_auth;
GRANT SELECT, INSERT, DELETE ON public.class_teachers TO cd_app;
GRANT UPDATE (class_id, teacher_id) ON public.class_teachers TO cd_app;
REVOKE ALL ON public.subject_teachers FROM PUBLIC, cd_app, cd_runtime, cd_auth;
GRANT SELECT, INSERT, DELETE ON public.subject_teachers TO cd_app;
GRANT UPDATE (subject_id, teacher_id) ON public.subject_teachers TO cd_app;
REVOKE ALL ON public.achievements FROM PUBLIC, cd_app, cd_runtime, cd_auth;
GRANT SELECT, INSERT ON public.achievements TO cd_app;
REVOKE ALL ON public.expenses FROM PUBLIC, cd_app, cd_runtime, cd_auth;
GRANT SELECT, INSERT, DELETE ON public.expenses TO cd_app;
GRANT UPDATE (amount, category, description, expense_date) ON public.expenses TO cd_app;
REVOKE ALL ON public.goals FROM PUBLIC, cd_app, cd_runtime, cd_auth;
GRANT SELECT, INSERT, DELETE ON public.goals TO cd_app;
GRANT UPDATE (color, current, is_completed, target, title, unit, updated_at) ON public.goals TO cd_app;
REVOKE ALL ON public.notes FROM PUBLIC, cd_app, cd_runtime, cd_auth;
GRANT SELECT, INSERT, DELETE ON public.notes TO cd_app;
GRANT UPDATE (category, color, content, is_pinned, title, updated_at) ON public.notes TO cd_app;
REVOKE ALL ON public.classroom_posts FROM PUBLIC, cd_app, cd_runtime, cd_auth;
GRANT SELECT, INSERT, DELETE ON public.classroom_posts TO cd_app;
GRANT UPDATE (attachments, content, faculty, is_pinned, is_published, scheduled_at, semester, share_slug, tags, updated_at, visibility) ON public.classroom_posts TO cd_app;
REVOKE ALL ON public.post_comments FROM PUBLIC, cd_app, cd_runtime, cd_auth;
GRANT SELECT, INSERT, DELETE ON public.post_comments TO cd_app;
GRANT UPDATE (content, parent_id, post_id, updated_at) ON public.post_comments TO cd_app;
REVOKE ALL ON public.post_reactions FROM PUBLIC, cd_app, cd_runtime, cd_auth;
GRANT SELECT, INSERT, DELETE ON public.post_reactions TO cd_app;
REVOKE ALL ON public.post_bookmarks FROM PUBLIC, cd_app, cd_runtime, cd_auth;
GRANT SELECT, INSERT, DELETE ON public.post_bookmarks TO cd_app;
REVOKE ALL ON public.polls FROM PUBLIC, cd_app, cd_runtime, cd_auth;
GRANT SELECT, INSERT, DELETE ON public.polls TO cd_app;
GRANT UPDATE (options, question, share_code) ON public.polls TO cd_app;
REVOKE ALL ON public.poll_votes FROM PUBLIC, cd_app, cd_runtime, cd_auth;
GRANT SELECT, INSERT ON public.poll_votes TO cd_app;
REVOKE ALL ON public.direct_messages FROM PUBLIC, cd_app, cd_runtime, cd_auth;
GRANT SELECT, INSERT, DELETE ON public.direct_messages TO cd_app;
GRANT UPDATE (is_read) ON public.direct_messages TO cd_app;
REVOKE ALL ON public.campus_events FROM PUBLIC, cd_app, cd_runtime, cd_auth;
GRANT SELECT, INSERT, DELETE ON public.campus_events TO cd_app;
GRANT UPDATE (description, end_time, event_date, event_type, faculty, is_global, location, start_time, title, updated_at) ON public.campus_events TO cd_app;
REVOKE ALL ON public.app_notifications FROM PUBLIC, cd_app, cd_runtime, cd_auth;
GRANT SELECT, INSERT, DELETE ON public.app_notifications TO cd_app;
GRANT UPDATE (content, is_active, title, type) ON public.app_notifications TO cd_app;
REVOKE ALL ON public.user_notification_reads FROM PUBLIC, cd_app, cd_runtime, cd_auth;
GRANT SELECT, INSERT ON public.user_notification_reads TO cd_app;
GRANT UPDATE (notification_id, read_at) ON public.user_notification_reads TO cd_app;
REVOKE ALL ON public.user_activity_notifications FROM PUBLIC, cd_app, cd_runtime, cd_auth;
GRANT SELECT ON public.user_activity_notifications TO cd_app;
GRANT UPDATE (is_read) ON public.user_activity_notifications TO cd_app;
REVOKE ALL ON public.marketplace_listings FROM PUBLIC, cd_app, cd_runtime, cd_auth;
GRANT SELECT, INSERT, DELETE ON public.marketplace_listings TO cd_app;
GRANT UPDATE (category, condition, description, image_urls, price, seller_faculty, seller_name, seller_semester, seller_username, status, title, updated_at) ON public.marketplace_listings TO cd_app;
REVOKE ALL ON public.tutor_profiles FROM PUBLIC, cd_app, cd_runtime, cd_auth;
GRANT SELECT, INSERT, DELETE ON public.tutor_profiles TO cd_app;
GRANT UPDATE (availability, bio, is_active, rate, subjects, tutor_faculty, tutor_name, tutor_semester, tutor_username, updated_at) ON public.tutor_profiles TO cd_app;
REVOKE ALL ON public.study_rooms FROM PUBLIC, cd_app, cd_runtime, cd_auth;
GRANT SELECT, INSERT, DELETE ON public.study_rooms TO cd_app;
GRANT UPDATE (invite_code, is_active, max_members, name, updated_at, video_link) ON public.study_rooms TO cd_app;
REVOKE ALL ON public.study_room_members FROM PUBLIC, cd_app, cd_runtime, cd_auth;
GRANT SELECT, INSERT, DELETE ON public.study_room_members TO cd_app;
GRANT UPDATE (joined_at, room_id) ON public.study_room_members TO cd_app;
REVOKE ALL ON public.shared_links FROM PUBLIC, cd_app, cd_runtime, cd_auth;
GRANT SELECT, INSERT, DELETE ON public.shared_links TO cd_app;
GRANT UPDATE (data, expires_at, include_classes, include_subjects, include_teachers, share_code, title, token, view_count) ON public.shared_links TO cd_app;
REVOKE ALL ON public.import_history FROM PUBLIC, cd_app, cd_runtime, cd_auth;
GRANT SELECT, INSERT ON public.import_history TO cd_app;
REVOKE ALL ON public.user_roles FROM PUBLIC, cd_app, cd_runtime, cd_auth;
GRANT SELECT, INSERT, DELETE ON public.user_roles TO cd_app;
GRANT UPDATE (role) ON public.user_roles TO cd_app;
REVOKE ALL ON public.user_blocks FROM PUBLIC, cd_app, cd_runtime, cd_auth;
GRANT SELECT, INSERT ON public.user_blocks TO cd_app;
GRANT UPDATE (reason, expires_at, is_active) ON public.user_blocks TO cd_app;
REVOKE ALL ON public.admin_audit_logs FROM PUBLIC, cd_app, cd_runtime, cd_auth;
GRANT SELECT, INSERT ON public.admin_audit_logs TO cd_app;
REVOKE ALL ON public.system_settings FROM PUBLIC, cd_app, cd_runtime, cd_auth;
GRANT SELECT, INSERT ON public.system_settings TO cd_app;
GRANT UPDATE (value, updated_by, updated_at) ON public.system_settings TO cd_app;
COMMIT;

