-- Synthetic fixtures for Stage 1.7. Fictional users only
-- (@example.invalid), deterministic UUIDs, no real data.
-- Load as migration owner AFTER 0002_canonical.sql. Idempotent:
-- ON CONFLICT DO NOTHING / DO UPDATE, safe to reload.
-- Actors:
--   A       11111111-1111-4111-8111-111111111111 student (owner)
--   B       22222222-2222-4222-8222-222222222222 student (other)
--   CR      33333333-3333-4333-8333-333333333333 cr
--   ADMIN   44444444-4444-4444-8444-444444444444 admin
--   SUPER   55555555-5555-4555-8555-555555555555 super_admin
--   BLOCKED 66666666-6666-4666-8666-666666666666 student, active block
--   DELETED 77777777-7777-4777-8777-777777777777 student, soft-deleted
BEGIN;
INSERT INTO public.profiles (id, user_id, name, email, username, faculty, semester,
  profile_setup_completed, is_soft_deleted, show_email, show_blood_group) VALUES
  ('a0000000-0000-4000-8000-000000000001','11111111-1111-4111-8111-111111111111','Synthetic A','a@example.invalid','synthetic_a','FBA',3,true,false,false,false),
  ('a0000000-0000-4000-8000-000000000002','22222222-2222-4222-8222-222222222222','Synthetic B','b@example.invalid','synthetic_b','FBA',3,true,false,false,false),
  ('a0000000-0000-4000-8000-000000000003','33333333-3333-4333-8333-333333333333','Synthetic CR','cr@example.invalid','synthetic_cr','FBA',3,true,false,false,false),
  ('a0000000-0000-4000-8000-000000000004','44444444-4444-4444-8444-444444444444','Synthetic Admin','admin@example.invalid','synthetic_admin','FBA',3,true,false,false,false),
  ('a0000000-0000-4000-8000-000000000005','55555555-5555-4555-8555-555555555555','Synthetic Super','super@example.invalid','synthetic_super','FBA',3,true,false,false,false),
  ('a0000000-0000-4000-8000-000000000006','66666666-6666-4666-8666-666666666666','Synthetic Blocked','blocked@example.invalid','synthetic_blocked','FBA',3,true,false,false,false),
  ('a0000000-0000-4000-8000-000000000007','77777777-7777-4777-8777-777777777777','Synthetic Deleted','deleted@example.invalid','synthetic_deleted','FBA',3,true,true,false,false)
ON CONFLICT (user_id) DO UPDATE SET is_soft_deleted = EXCLUDED.is_soft_deleted;
INSERT INTO public.user_roles (id, user_id, role) VALUES
  ('a0000000-0000-4000-8000-000000000011','11111111-1111-4111-8111-111111111111','student'),
  ('a0000000-0000-4000-8000-000000000012','22222222-2222-4222-8222-222222222222','student'),
  ('a0000000-0000-4000-8000-000000000013','33333333-3333-4333-8333-333333333333','cr'),
  ('a0000000-0000-4000-8000-000000000014','44444444-4444-4444-8444-444444444444','admin'),
  ('a0000000-0000-4000-8000-000000000015','55555555-5555-4555-8555-555555555555','super_admin'),
  ('a0000000-0000-4000-8000-000000000016','66666666-6666-4666-8666-666666666666','student'),
  ('a0000000-0000-4000-8000-000000000017','77777777-7777-4777-8777-777777777777','student')
ON CONFLICT (user_id, role) DO NOTHING;
-- Block history: active block for BLOCKED, expired + inactive rows
-- for A (A must NOT be blocked: is_active AND not expired).
INSERT INTO public.user_blocks (id, user_id, reason, blocked_by, expires_at, is_active) VALUES
  ('a0000000-0000-4000-8000-000000000021','66666666-6666-4666-8666-666666666666','synthetic active block','44444444-4444-4444-8444-444444444444',NULL,true),
  ('a0000000-0000-4000-8000-000000000022','11111111-1111-4111-8111-111111111111','synthetic expired block','44444444-4444-4444-8444-444444444444',now() - interval '1 day',true),
  ('a0000000-0000-4000-8000-000000000023','11111111-1111-4111-8111-111111111111','synthetic inactive block','44444444-4444-4444-8444-444444444444',NULL,false)
ON CONFLICT (id) DO UPDATE SET is_active = EXCLUDED.is_active, expires_at = EXCLUDED.expires_at;
INSERT INTO public.teachers (id, user_id, first_name, last_name) VALUES
  ('a0000000-0000-4000-8000-000000000031','11111111-1111-4111-8111-111111111111','Synthetic','Teacher A'),
  ('a0000000-0000-4000-8000-000000000032','22222222-2222-4222-8222-222222222222','Synthetic','Teacher B')
ON CONFLICT (id) DO NOTHING;
INSERT INTO public.terms (id, user_id, name, start_date, end_date) VALUES
  ('a0000000-0000-4000-8000-000000000041','11111111-1111-4111-8111-111111111111','Synthetic Term','2026-01-01','2026-06-30')
ON CONFLICT (id) DO NOTHING;
INSERT INTO public.subjects (id, user_id, name, teacher_id) VALUES
  ('a0000000-0000-4000-8000-000000000051','11111111-1111-4111-8111-111111111111','Synthetic Subject A','a0000000-0000-4000-8000-000000000031'),
  ('a0000000-0000-4000-8000-000000000052','22222222-2222-4222-8222-222222222222','Synthetic Subject B','a0000000-0000-4000-8000-000000000032')
ON CONFLICT (id) DO NOTHING;
INSERT INTO public.classes (id, user_id, subject_id, day, start_time, end_time) VALUES
  ('a0000000-0000-4000-8000-000000000061','11111111-1111-4111-8111-111111111111','a0000000-0000-4000-8000-000000000051',1,'09:00','10:30')
ON CONFLICT (id) DO NOTHING;
INSERT INTO public.tasks (id, user_id, subject_id, title, due_date) VALUES
  ('a0000000-0000-4000-8000-000000000071','11111111-1111-4111-8111-111111111111','a0000000-0000-4000-8000-000000000051','Synthetic Task A','2026-02-01')
ON CONFLICT (id) DO NOTHING;
INSERT INTO public.attendance (id, user_id, subject_id, class_id, date, status) VALUES
  ('a0000000-0000-4000-8000-000000000081','11111111-1111-4111-8111-111111111111','a0000000-0000-4000-8000-000000000051','a0000000-0000-4000-8000-000000000061','2026-01-05','present')
ON CONFLICT (id) DO NOTHING;
INSERT INTO public.grades (id, user_id, subject_id, term_id, date, value) VALUES
  ('a0000000-0000-4000-8000-000000000091','11111111-1111-4111-8111-111111111111','a0000000-0000-4000-8000-000000000051','a0000000-0000-4000-8000-000000000041','2026-01-06',90)
ON CONFLICT (id) DO NOTHING;
INSERT INTO public.class_teachers (id, user_id, class_id, teacher_id) VALUES
  ('a0000000-0000-4000-8000-000000000101','11111111-1111-4111-8111-111111111111','a0000000-0000-4000-8000-000000000061','a0000000-0000-4000-8000-000000000031')
ON CONFLICT (id) DO NOTHING;
INSERT INTO public.subject_teachers (id, user_id, subject_id, teacher_id) VALUES
  ('a0000000-0000-4000-8000-000000000111','11111111-1111-4111-8111-111111111111','a0000000-0000-4000-8000-000000000051','a0000000-0000-4000-8000-000000000031')
ON CONFLICT (id) DO NOTHING;
INSERT INTO public.achievements (id, user_id, achievement_key) VALUES
  ('a0000000-0000-4000-8000-000000000121','11111111-1111-4111-8111-111111111111','synthetic_first')
ON CONFLICT (id) DO NOTHING;
INSERT INTO public.expenses (id, user_id, amount, category) VALUES
  ('a0000000-0000-4000-8000-000000000131','11111111-1111-4111-8111-111111111111',100,'synthetic')
ON CONFLICT (id) DO NOTHING;
INSERT INTO public.goals (id, user_id, title, target, current) VALUES
  ('a0000000-0000-4000-8000-000000000141','11111111-1111-4111-8111-111111111111','Synthetic Goal',10,1)
ON CONFLICT (id) DO NOTHING;
INSERT INTO public.notes (id, user_id, title, content) VALUES
  ('a0000000-0000-4000-8000-000000000151','11111111-1111-4111-8111-111111111111','Synthetic Note','synthetic body')
ON CONFLICT (id) DO NOTHING;
INSERT INTO public.classroom_posts (id, user_id, content, faculty, semester, visibility, is_published, share_slug) VALUES
  ('a0000000-0000-4000-8000-000000000161','11111111-1111-4111-8111-111111111111','Synthetic published post','FBA',3,'everyone',true,'synthetic-post-a'),
  ('a0000000-0000-4000-8000-000000000162','11111111-1111-4111-8111-111111111111','Synthetic private post','FBA',3,'admin',true,'synthetic-post-private'),
  ('a0000000-0000-4000-8000-000000000163','11111111-1111-4111-8111-111111111111','Synthetic scheduled post','FBA',3,'everyone',false,'synthetic-post-scheduled')
ON CONFLICT (id) DO NOTHING;
INSERT INTO public.post_comments (id, user_id, post_id, content) VALUES
  ('a0000000-0000-4000-8000-000000000171','22222222-2222-4222-8222-222222222222','a0000000-0000-4000-8000-000000000161','Synthetic comment')
ON CONFLICT (id) DO NOTHING;
INSERT INTO public.post_reactions (id, user_id, post_id, emoji) VALUES
  ('a0000000-0000-4000-8000-000000000181','22222222-2222-4222-8222-222222222222','a0000000-0000-4000-8000-000000000161','👍')
ON CONFLICT (id) DO NOTHING;
INSERT INTO public.post_bookmarks (id, user_id, post_id) VALUES
  ('a0000000-0000-4000-8000-000000000191','22222222-2222-4222-8222-222222222222','a0000000-0000-4000-8000-000000000161')
ON CONFLICT (id) DO NOTHING;
INSERT INTO public.polls (id, user_id, question, options, share_code) VALUES
  ('a0000000-0000-4000-8000-000000000201','22222222-2222-4222-8222-222222222222','Synthetic poll?','["yes","no"]'::jsonb,'synthetic-poll')
ON CONFLICT (id) DO NOTHING;
INSERT INTO public.poll_votes (id, poll_id, voter_id, option_index) VALUES
  ('a0000000-0000-4000-8000-000000000211','a0000000-0000-4000-8000-000000000201','11111111-1111-4111-8111-111111111111',0)
ON CONFLICT (id) DO NOTHING;
INSERT INTO public.direct_messages (id, sender_id, receiver_id, content) VALUES
  ('a0000000-0000-4000-8000-000000000221','11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222','Synthetic message')
ON CONFLICT (id) DO NOTHING;
INSERT INTO public.campus_events (id, created_by, title, event_date, is_global) VALUES
  ('a0000000-0000-4000-8000-000000000231','33333333-3333-4333-8333-333333333333','Synthetic Event','2026-02-02',true)
ON CONFLICT (id) DO NOTHING;
INSERT INTO public.app_notifications (id, created_by, title, content, is_active) VALUES
  ('a0000000-0000-4000-8000-000000000241','44444444-4444-4444-8444-444444444444','Synthetic Notice','synthetic body',true),
  ('a0000000-0000-4000-8000-000000000242','44444444-4444-4444-8444-444444444444','Synthetic Inactive Notice','synthetic body',false)
ON CONFLICT (id) DO NOTHING;
INSERT INTO public.user_notification_reads (id, user_id, notification_id) VALUES
  ('a0000000-0000-4000-8000-000000000251','11111111-1111-4111-8111-111111111111','a0000000-0000-4000-8000-000000000241')
ON CONFLICT (id) DO NOTHING;
INSERT INTO public.user_activity_notifications (id, user_id, actor_id, type, reference_id, content) VALUES
  ('a0000000-0000-4000-8000-000000000261','11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222','comment','a0000000-0000-4000-8000-000000000161','Synthetic activity')
ON CONFLICT (id) DO NOTHING;
INSERT INTO public.marketplace_listings (id, user_id, title, price, status) VALUES
  ('a0000000-0000-4000-8000-000000000271','11111111-1111-4111-8111-111111111111','Synthetic Listing',500,'active'),
  ('a0000000-0000-4000-8000-000000000272','11111111-1111-4111-8111-111111111111','Synthetic Sold Listing',500,'sold')
ON CONFLICT (id) DO NOTHING;
INSERT INTO public.tutor_profiles (id, user_id, tutor_name, is_active) VALUES
  ('a0000000-0000-4000-8000-000000000281','11111111-1111-4111-8111-111111111111','Synthetic Tutor A',true)
ON CONFLICT (id) DO NOTHING;
INSERT INTO public.study_rooms (id, created_by, name, invite_code, is_active) VALUES
  ('a0000000-0000-4000-8000-000000000291','11111111-1111-4111-8111-111111111111','Synthetic Room','synthetic-room',true)
ON CONFLICT (id) DO NOTHING;
INSERT INTO public.study_room_members (id, room_id, user_id) VALUES
  ('a0000000-0000-4000-8000-000000000301','a0000000-0000-4000-8000-000000000291','22222222-2222-4222-8222-222222222222')
ON CONFLICT (id) DO NOTHING;
INSERT INTO public.shared_links (id, user_id, title, token, share_code, data, expires_at) VALUES
  ('a0000000-0000-4000-8000-000000000311','11111111-1111-4111-8111-111111111111','Synthetic Share','synthetic-token-a','synthetic-code-a','{"synthetic":true}'::jsonb, now() + interval '30 days'),
  ('a0000000-0000-4000-8000-000000000312','11111111-1111-4111-8111-111111111111','Synthetic Expired Share','synthetic-token-expired','synthetic-code-expired','{"synthetic":true}'::jsonb, now() - interval '1 day')
ON CONFLICT (id) DO UPDATE SET expires_at = EXCLUDED.expires_at;
INSERT INTO public.import_history (id, user_id, shared_link_id) VALUES
  ('a0000000-0000-4000-8000-000000000321','22222222-2222-4222-8222-222222222222','a0000000-0000-4000-8000-000000000311')
ON CONFLICT (id) DO NOTHING;
INSERT INTO public.admin_audit_logs (id, admin_id, action, target_type, target_id) VALUES
  ('a0000000-0000-4000-8000-000000000331','44444444-4444-4444-8444-444444444444','synthetic_action','user','11111111-1111-4111-8111-111111111111')
ON CONFLICT (id) DO NOTHING;
INSERT INTO public.system_settings (key, value, updated_by) VALUES
  ('maintenance_mode', '{"enabled": false}'::jsonb, '55555555-5555-4555-8555-555555555555')
ON CONFLICT (key) DO UPDATE SET value = '{"enabled": false}'::jsonb,
  updated_by = EXCLUDED.updated_by;
COMMIT;
