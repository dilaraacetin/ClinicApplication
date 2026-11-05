-- ===========================================================================
-- SEED 01 — Clinic, floors, rooms, team, work schedules, package definitions
--
-- DEVELOPMENT ONLY. Never applied to production.
-- The names and data are fictional; no real patient data is used.
--
-- The data mirrors the design mockups (docs/01-BACKEND.md § 7) so the screens
-- look realistic during development.
--
-- Development credentials — password for every account: Klinik2026!
--   yonetici@klinik.test       Selma Uçar      (admin)
--   emre@klinik.test           Emre Kaya       (therapist, full-time)
--   zeynep@klinik.test         Zeynep Arslan   (therapist, full-time)
--   deniz@klinik.test          Deniz Öztürk    (therapist, full-time)
--   ayse.tan@klinik.test       Ayşe Tan        (therapist, part-time)
--   resepsiyon@klinik.test     Merve Şahin     (receptionist)
-- ===========================================================================

-- --- Clinic ----------------------------------------------------------------
insert into public.clinics (id, name, timezone, address, phone) values
  ('c1111111-1111-1111-1111-111111111111', 'Denge Fizyoterapi & Reformer', 'Europe/Istanbul',
   'Caferağa Mah. Moda Cad. No 12/3, Kadıköy / İstanbul', '0216 330 14 40');

-- --- Users -----------------------------------------------------------------
-- auth.users rows are written directly, along with an auth.identities row so
-- email/password sign-in works in local development.
do $$
declare
  team record;
  pwd_hash text := extensions.crypt('Klinik2026!', extensions.gen_salt('bf'));
begin
  for team in
    select * from (values
      ('a0000000-0000-0000-0000-000000000001'::uuid, 'yonetici@klinik.test'),
      ('a0000000-0000-0000-0000-000000000002'::uuid, 'emre@klinik.test'),
      ('a0000000-0000-0000-0000-000000000003'::uuid, 'zeynep@klinik.test'),
      ('a0000000-0000-0000-0000-000000000004'::uuid, 'deniz@klinik.test'),
      ('a0000000-0000-0000-0000-000000000005'::uuid, 'ayse.tan@klinik.test'),
      ('a0000000-0000-0000-0000-000000000006'::uuid, 'resepsiyon@klinik.test')
    ) as t(user_id, email)
  loop
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
      confirmation_token, recovery_token, email_change_token_new, email_change
    ) values (
      '00000000-0000-0000-0000-000000000000', team.user_id, 'authenticated',
      'authenticated', team.email, pwd_hash, now(), now(), now(),
      '{"provider":"email","providers":["email"]}', '{}', '', '', '', ''
    );

    insert into auth.identities (
      id, user_id, provider_id, identity_data, provider,
      last_sign_in_at, created_at, updated_at
    ) values (
      gen_random_uuid(), team.user_id, team.user_id::text,
      jsonb_build_object(
        'sub', team.user_id::text, 'email', team.email, 'email_verified', true
      ),
      'email', now(), now(), now()
    );
  end loop;
end $$;

-- `activated_at` is set below rather than left null: these are people already
-- working at the clinic, not outstanding invitations (docs/04 § 2).
insert into public.profiles
  (id, user_id, clinic_id, full_name, role, title, employment_type)
values
  ('b0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000001',
   'c1111111-1111-1111-1111-111111111111', 'Selma Uçar', 'admin', 'Klinik sahibi', 'full_time'),
  ('b0000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0000-000000000002',
   'c1111111-1111-1111-1111-111111111111', 'Emre Kaya', 'therapist', 'Fizyoterapist', 'full_time'),
  ('b0000000-0000-0000-0000-000000000003', 'a0000000-0000-0000-0000-000000000003',
   'c1111111-1111-1111-1111-111111111111', 'Zeynep Arslan', 'therapist', 'Reformer eğitmeni', 'full_time'),
  ('b0000000-0000-0000-0000-000000000004', 'a0000000-0000-0000-0000-000000000004',
   'c1111111-1111-1111-1111-111111111111', 'Deniz Öztürk', 'therapist', 'Fizyoterapist', 'full_time'),
  ('b0000000-0000-0000-0000-000000000005', 'a0000000-0000-0000-0000-000000000005',
   'c1111111-1111-1111-1111-111111111111', 'Ayşe Tan', 'therapist', 'Reformer eğitmeni', 'part_time'),
  ('b0000000-0000-0000-0000-000000000006', 'a0000000-0000-0000-0000-000000000006',
   'c1111111-1111-1111-1111-111111111111', 'Merve Şahin', 'receptionist', 'Resepsiyon', 'full_time');

update public.profiles set activated_at = created_at;

-- --- Floors and rooms ------------------------------------------------------
-- Floor 1: 2 rooms, floor 2: 3 rooms. K2·S3 is the physiotherapy room.
insert into public.floors (id, clinic_id, name, sort_order) values
  ('d0000000-0000-0000-0000-000000000001', 'c1111111-1111-1111-1111-111111111111', 'Kat 1', 1),
  ('d0000000-0000-0000-0000-000000000002', 'c1111111-1111-1111-1111-111111111111', 'Kat 2', 2);

insert into public.rooms
  (id, clinic_id, floor_id, name, sort_order, room_type, capacity)
values
  ('e0000000-0000-0000-0000-000000000011', 'c1111111-1111-1111-1111-111111111111',
   'd0000000-0000-0000-0000-000000000001', 'Salon 1', 1, 'reformer', 1),
  ('e0000000-0000-0000-0000-000000000012', 'c1111111-1111-1111-1111-111111111111',
   'd0000000-0000-0000-0000-000000000001', 'Salon 2', 2, 'reformer', 1),
  ('e0000000-0000-0000-0000-000000000021', 'c1111111-1111-1111-1111-111111111111',
   'd0000000-0000-0000-0000-000000000002', 'Salon 1', 1, 'reformer', 1),
  ('e0000000-0000-0000-0000-000000000022', 'c1111111-1111-1111-1111-111111111111',
   'd0000000-0000-0000-0000-000000000002', 'Salon 2', 2, 'reformer', 1),
  ('e0000000-0000-0000-0000-000000000023', 'c1111111-1111-1111-1111-111111111111',
   'd0000000-0000-0000-0000-000000000002', 'Salon 3', 3, 'fizyoterapi', 1);

-- --- Work schedules --------------------------------------------------------
-- weekday: 0 = Sunday … 6 = Saturday
insert into public.work_schedules (clinic_id, therapist_id, weekday, starts_at, ends_at)
select
  'c1111111-1111-1111-1111-111111111111',
  s.therapist_id,
  s.weekday,
  s.starts_at,
  s.ends_at
from (values
  -- Emre Kaya: Mon-Fri 09:00-18:00
  ('b0000000-0000-0000-0000-000000000002'::uuid, 1, '09:00'::time, '18:00'::time),
  ('b0000000-0000-0000-0000-000000000002'::uuid, 2, '09:00'::time, '18:00'::time),
  ('b0000000-0000-0000-0000-000000000002'::uuid, 3, '09:00'::time, '18:00'::time),
  ('b0000000-0000-0000-0000-000000000002'::uuid, 4, '09:00'::time, '18:00'::time),
  ('b0000000-0000-0000-0000-000000000002'::uuid, 5, '09:00'::time, '18:00'::time),
  -- Zeynep Arslan: Mon-Fri 10:00-19:00
  ('b0000000-0000-0000-0000-000000000003'::uuid, 1, '10:00'::time, '19:00'::time),
  ('b0000000-0000-0000-0000-000000000003'::uuid, 2, '10:00'::time, '19:00'::time),
  ('b0000000-0000-0000-0000-000000000003'::uuid, 3, '10:00'::time, '19:00'::time),
  ('b0000000-0000-0000-0000-000000000003'::uuid, 4, '10:00'::time, '19:00'::time),
  ('b0000000-0000-0000-0000-000000000003'::uuid, 5, '10:00'::time, '19:00'::time),
  -- Deniz Öztürk: Mon-Sat 09:00-17:00
  ('b0000000-0000-0000-0000-000000000004'::uuid, 1, '09:00'::time, '17:00'::time),
  ('b0000000-0000-0000-0000-000000000004'::uuid, 2, '09:00'::time, '17:00'::time),
  ('b0000000-0000-0000-0000-000000000004'::uuid, 3, '09:00'::time, '17:00'::time),
  ('b0000000-0000-0000-0000-000000000004'::uuid, 4, '09:00'::time, '17:00'::time),
  ('b0000000-0000-0000-0000-000000000004'::uuid, 5, '09:00'::time, '17:00'::time),
  ('b0000000-0000-0000-0000-000000000004'::uuid, 6, '09:00'::time, '14:00'::time),
  -- Ayşe Tan (part-time): Tuesday and Thursday 13:00-18:00
  ('b0000000-0000-0000-0000-000000000005'::uuid, 2, '13:00'::time, '18:00'::time),
  ('b0000000-0000-0000-0000-000000000005'::uuid, 4, '13:00'::time, '18:00'::time)
) as s(therapist_id, weekday, starts_at, ends_at);

-- --- Package definitions ---------------------------------------------------
insert into public.package_definitions (id, clinic_id, name, session_count, price) values
  ('f0000000-0000-0000-0000-000000000001', 'c1111111-1111-1111-1111-111111111111',
   '10 Seans Reformer', 10, 12000),
  ('f0000000-0000-0000-0000-000000000002', 'c1111111-1111-1111-1111-111111111111',
   '20 Seans Reformer', 20, 22000),
  ('f0000000-0000-0000-0000-000000000003', 'c1111111-1111-1111-1111-111111111111',
   '8 Seans Fizyoterapi', 8, 9600),
  ('f0000000-0000-0000-0000-000000000004', 'c1111111-1111-1111-1111-111111111111',
   'Tek Seans', 1, 1400);
