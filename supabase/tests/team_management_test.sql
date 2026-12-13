-- ===========================================================================
-- Team management (pgTAP)
--
-- Edge functions own the auth user and the invitation e-mail; the rules live in
-- SQL: who may invite, a clinic always keeps an admin, and deactivating someone
-- destroys none of their work.
-- ===========================================================================

begin;

create extension if not exists pgtap with schema extensions;

select plan(25);

-- Seeded identities used throughout:
--   b…0001 Selma Uçar      admin
--   b…0002 Emre Kaya       therapist
--   b…0006 Merve Şahin     receptionist
-- Auth users for the invited employees; in production the edge function
-- creates these.
insert into auth.users (id, instance_id, aud, role, email, created_at, updated_at)
values
  ('a0000000-0000-0000-0000-0000000000ff',
   '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'yeni@klinik.test', now(), now()),
  ('a0000000-0000-0000-0000-0000000000fe',
   '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'yeni2@klinik.test', now(), now());

-- Seed appointments are anchored to today's clock, so a therapist may have none
-- left by the afternoon; the reassignment count needs a future one.
insert into public.appointments
  (clinic_id, patient_id, therapist_id, room_id, starts_at, ends_at)
values ('c1111111-1111-1111-1111-111111111111',
        '11110000-0000-0000-0000-000000000001',
        'b0000000-0000-0000-0000-000000000002',
        'e0000000-0000-0000-0000-000000000021',
        now() + interval '7 days',
        now() + interval '7 days 1 hour');

-- ---------------------------------------------------------------------------
-- 1) Inviting is the admin's alone
-- ---------------------------------------------------------------------------
set local role service_role;

select throws_ok(
  $$ select public.admin_invite_employee(
       'b0000000-0000-0000-0000-000000000002',   -- a therapist as the actor
       'a0000000-0000-0000-0000-0000000000ff',
       'Yeni Terapist', 'therapist', 'Fizyoterapist', 'full_time', '[]'::jsonb) $$,
  '42501',
  'Bu işlem için yönetici yetkisi gerekir.',
  'A therapist cannot invite an employee'
);

select throws_ok(
  $$ select public.admin_invite_employee(
       'b0000000-0000-0000-0000-000000000006',   -- the receptionist
       'a0000000-0000-0000-0000-0000000000ff',
       'Yeni Terapist', 'therapist', null, 'full_time', '[]'::jsonb) $$,
  '42501',
  null,
  'A receptionist cannot invite an employee'
);

-- ---------------------------------------------------------------------------
-- 2) An admin's invitation writes the profile, the schedule and the audit row
-- ---------------------------------------------------------------------------
select lives_ok(
  $$ select public.admin_invite_employee(
       'b0000000-0000-0000-0000-000000000001',
       'a0000000-0000-0000-0000-0000000000ff',
       'Yeni Terapist', 'therapist', 'Reformer eğitmeni', 'part_time',
       '[{"weekday":1,"starts_at":"09:00","ends_at":"18:00"},
         {"weekday":3,"starts_at":"09:00","ends_at":"18:00"}]'::jsonb) $$,
  'An admin can invite an employee'
);

select is(
  (select clinic_id from public.profiles where full_name = 'Yeni Terapist'),
  'c1111111-1111-1111-1111-111111111111'::uuid,
  'The invited employee lands in the inviting admin''s clinic'
);

select isnt(
  (select invited_at from public.profiles where full_name = 'Yeni Terapist'),
  null,
  'The invitation is timestamped'
);

select is(
  (select activated_at from public.profiles where full_name = 'Yeni Terapist'),
  null,
  'An invitation that has not been accepted has no activation date'
);

select is(
  (select count(*)::int from public.work_schedules w
   join public.profiles p on p.id = w.therapist_id
   where p.full_name = 'Yeni Terapist'),
  2,
  'The weekly schedule sent with the invitation is stored'
);

select isnt_empty(
  $$ select 1 from public.audit_logs
     where entity = 'profiles' and meta ->> 'source' = 'invite_employee' $$,
  'The invitation is recorded in the audit log'
);

-- A receptionist has no therapy schedule, so one is not invented for them.
select is(
  (select count(*)::int from public.work_schedules w
   join public.profiles p on p.id = w.therapist_id
   where p.full_name = 'Yeni Resepsiyon'),
  0,
  'A receptionist is invited without a therapy schedule'
) from (
  select public.admin_invite_employee(
    'b0000000-0000-0000-0000-000000000001',
    'a0000000-0000-0000-0000-0000000000fe',
    'Yeni Resepsiyon', 'receptionist', null, 'full_time',
    '[{"weekday":1,"starts_at":"09:00","ends_at":"18:00"}]'::jsonb)
) as invited;

-- ---------------------------------------------------------------------------
-- 3) Re-inviting only while the invitation is outstanding
-- ---------------------------------------------------------------------------
select lives_ok(
  $$ select public.admin_reinvite_employee(
       'b0000000-0000-0000-0000-000000000001',
       (select id from public.profiles where full_name = 'Yeni Terapist')) $$,
  'An outstanding invitation can be sent again'
);

select throws_ok(
  $$ select public.admin_reinvite_employee(
       'b0000000-0000-0000-0000-000000000001',
       'b0000000-0000-0000-0000-000000000002') $$,
  '42501',
  null,
  'An employee who already signed in cannot be "re-invited"'
);

-- ---------------------------------------------------------------------------
-- 4) Retiring an employee
-- ---------------------------------------------------------------------------
select throws_ok(
  $$ select public.admin_set_employee_status(
       'b0000000-0000-0000-0000-000000000001',
       'b0000000-0000-0000-0000-000000000001', false) $$,
  '23514',
  'Kendi hesabınızı pasife alamazsınız.',
  'An admin cannot deactivate their own account'
);

-- The count is returned so the admin can reassign those appointments.
select cmp_ok(
  (select future_appointments from public.admin_set_employee_status(
     'b0000000-0000-0000-0000-000000000001',
     'b0000000-0000-0000-0000-000000000002', false)),
  '>=',
  1,
  'Deactivation reports how many future appointments need reassigning'
);

select is(
  (select is_active from public.profiles where id = 'b0000000-0000-0000-0000-000000000002'),
  false,
  'The retired employee is no longer active'
);

select isnt(
  (select deactivated_at from public.profiles where id = 'b0000000-0000-0000-0000-000000000002'),
  null,
  'Deactivation is timestamped'
);

select isnt_empty(
  $$ select 1 from public.audit_logs
     where entity = 'profiles' and meta ->> 'source' = 'deactivate_employee' $$,
  'Deactivation is recorded in the audit log'
);

-- Accounts are deactivated, never deleted, so the work stays.
select isnt_empty(
  $$ select 1 from public.session_notes
     where author_id = 'b0000000-0000-0000-0000-000000000002' $$,
  'A retired therapist''s session notes are untouched'
);

select isnt_empty(
  $$ select 1 from public.appointments
     where therapist_id = 'b0000000-0000-0000-0000-000000000002' $$,
  'A retired therapist''s appointments are not cancelled or deleted'
);

reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-0000-0000-000000000001","role":"authenticated"}';

select is_empty(
  $$ select 1 from public.get_team_overview(date_trunc('week', current_date)::date)
     where therapist_id = 'b0000000-0000-0000-0000-000000000002' $$,
  'A retired therapist is gone from the team overview'
);

-- An admin cannot flip the column directly: that would skip the auth ban and
-- leave the account able to sign in.
select throws_ok(
  $$ update public.profiles set is_active = true
     where id = 'b0000000-0000-0000-0000-000000000002' $$,
  '42501',
  'Çalışan durumu yalnızca Ekip yönetimi üzerinden değiştirilebilir.',
  'Employee status cannot be changed by a direct UPDATE'
);

-- ---------------------------------------------------------------------------
-- 5) Bringing someone back clears the retirement
-- ---------------------------------------------------------------------------
reset role;
set local role service_role;

select lives_ok(
  $$ select public.admin_set_employee_status(
       'b0000000-0000-0000-0000-000000000001',
       'b0000000-0000-0000-0000-000000000002', true) $$,
  'A retired employee can be brought back'
);

select is(
  (select deactivated_at from public.profiles
   where id = 'b0000000-0000-0000-0000-000000000002'),
  null,
  'Reactivation clears the deactivation date'
);

-- ---------------------------------------------------------------------------
-- 6) The clinic always keeps an admin
-- ---------------------------------------------------------------------------
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-0000-0000-000000000001","role":"authenticated"}';

select throws_ok(
  $$ update public.profiles set role = 'therapist'
     where id = 'b0000000-0000-0000-0000-000000000001' $$,
  '23514',
  'Klinikte en az bir aktif yönetici kalmalı.',
  'The only admin cannot demote themselves'
);

-- ---------------------------------------------------------------------------
-- 7) An employee edits their own name and nothing else
-- ---------------------------------------------------------------------------
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-0000-0000-000000000002","role":"authenticated"}';

select lives_ok(
  $$ update public.profiles set full_name = 'Emre Kaya Yılmaz'
     where id = 'b0000000-0000-0000-0000-000000000002' $$,
  'A therapist can correct their own name'
);

select throws_ok(
  $$ update public.profiles set role = 'admin'
     where id = 'b0000000-0000-0000-0000-000000000002' $$,
  '42501',
  'Yalnızca kendi adınızı ve unvanınızı güncelleyebilirsiniz.',
  'A therapist cannot promote themselves through the self-update policy'
);

select * from finish();

rollback;
