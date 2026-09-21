-- ===========================================================================
-- RLS and access-control tests (pgTAP)
--
-- Run with:  supabase test db
--
-- The tests rely on the seed data (supabase/seed/). Role behaviour is measured
-- by impersonating the user's JWT:
--   set local role authenticated;
--   set local request.jwt.claims = '{"sub": "<auth.users.id>", ...}';
--
-- Note: when RLS blocks a SELECT/UPDATE it does not raise, it filters rows.
-- So the "cannot see" / "cannot change" tests assert an empty result or an
-- unchanged value; only an INSERT violation raises.
-- ===========================================================================

begin;

create extension if not exists pgtap with schema extensions;

select plan(25);

-- ---------------------------------------------------------------------------
-- 1) Is RLS enabled on every table?
-- ---------------------------------------------------------------------------
select is_empty(
  $$ select c.relname::text
     from pg_class c
     join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public'
       and c.relkind = 'r'
       and not c.relrowsecurity $$,
  'RLS is enabled on every table in the public schema'
);

-- ---------------------------------------------------------------------------
-- 2) Admin (Selma Uçar) — full access within the clinic
-- ---------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-0000-0000-000000000001","role":"authenticated"}';

select is(
  (select count(*)::int from public.patients),
  20,
  'Admin sees all 20 patients in the clinic'
);

select is(
  (select count(*)::int from public.appointments),
  20,
  'Admin sees every appointment'
);

select isnt_empty(
  $$ select 1 from public.overtime_records $$,
  'Admin sees overtime records'
);

select isnt_empty(
  $$ select 1 from public.audit_logs $$,
  'Admin can read the audit logs'
);

select isnt_empty(
  $$ select 1 from public.work_schedules $$,
  'Admin sees work schedules'
);

-- No role can modify the audit log: the privilege is revoked.
select throws_ok(
  $$ update public.audit_logs set action = 'read'
     where id = (select min(id) from public.audit_logs) $$,
  '42501',
  null,
  'An audit log row CANNOT be modified, not even by an admin'
);

-- The single RPC behind the Team & overtime screen returns data to an admin.
select isnt_empty(
  $$ select 1 from public.get_team_overview(current_date) $$,
  'get_team_overview returns therapist rows to an admin'
);

select is(
  (select session_count from public.get_day_summary(current_date)),
  18,
  'get_day_summary counts today''s 18 appointments'
);

-- ---------------------------------------------------------------------------
-- 3) Receptionist (Merve Şahin) — patients and appointments yes, overtime and audit no
-- ---------------------------------------------------------------------------
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-0000-0000-000000000006","role":"authenticated"}';

select is(
  (select count(*)::int from public.patients),
  20,
  'Receptionist sees every patient'
);

select is(
  (select count(*)::int from public.appointments),
  20,
  'Receptionist sees every appointment'
);

select isnt_empty(
  $$ select 1 from public.session_notes $$,
  'Receptionist sees the clinical content of session notes'
);

select is_empty(
  $$ select 1 from public.work_schedules $$,
  'Receptionist CANNOT see work schedules'
);

select is_empty(
  $$ select 1 from public.overtime_records $$,
  'Receptionist CANNOT see overtime records'
);

select is_empty(
  $$ select 1 from public.audit_logs $$,
  'Receptionist CANNOT see the audit logs'
);

select throws_ok(
  $$ insert into public.session_notes
       (clinic_id, appointment_id, patient_id, author_id, subjective, status)
     values ('c1111111-1111-1111-1111-111111111111',
             '33330000-0000-0000-0000-000000000013',
             '11110000-0000-0000-0000-000000000014',
             'b0000000-0000-0000-0000-000000000006', 'deneme', 'draft') $$,
  '42501',
  null,
  'Receptionist CANNOT write a session note'
);

-- ---------------------------------------------------------------------------
-- 4) Therapist (Emre Kaya) — only their own schedule and their own patients
-- ---------------------------------------------------------------------------
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-0000-0000-000000000002","role":"authenticated"}';

select is_empty(
  $$ select 1 from public.appointments
     where therapist_id <> 'b0000000-0000-0000-0000-000000000002' $$,
  'Therapist sees only their own appointments'
);

select cmp_ok(
  (select count(*)::int from public.patients),
  '<',
  20,
  'Therapist does not see every patient in the clinic'
);

select isnt_empty(
  $$ select 1 from public.patients
     where id = '11110000-0000-0000-0000-000000000001' $$,
  'Therapist sees a patient they are primary therapist for (Ayşe Yılmaz)'
);

select is_empty(
  $$ select 1 from public.patients
     where id = '11110000-0000-0000-0000-000000000011' $$,
  'Therapist CANNOT see an unrelated patient (Deniz Koç)'
);

select is_empty(
  $$ select 1 from public.work_schedules
     where therapist_id <> 'b0000000-0000-0000-0000-000000000002' $$,
  'Therapist CANNOT see someone else''s work schedule'
);

select is_empty(
  $$ select 1 from public.audit_logs $$,
  'Therapist CANNOT see the audit logs'
);

-- There is no UPDATE policy for a therapist: the query does not raise, it simply
-- touches no rows. The record must stay 'pending'.
update public.overtime_records
set status = 'approved'
where therapist_id = 'b0000000-0000-0000-0000-000000000002';

select is(
  (select status from public.overtime_records
   where therapist_id = 'b0000000-0000-0000-0000-000000000002' limit 1),
  'pending',
  'Terapist kendi ekstra mesaisini ONAYLAYAMAZ'
);

-- ---------------------------------------------------------------------------
-- 5) Business rules (role-independent, at trigger and constraint level)
-- ---------------------------------------------------------------------------
reset role;

select throws_ok(
  $$ update public.session_notes set subjective = 'changed'
     where status = 'final' $$,
  'P0001',
  'A final session note cannot be edited. Add an amendment (note_amendments) instead.',
  'A final session note CANNOT be modified'
);

select throws_ok(
  $$ insert into public.appointments
       (clinic_id, patient_id, therapist_id, room_id, starts_at, ends_at)
     select clinic_id, patient_id, therapist_id, room_id, starts_at, ends_at
     from public.appointments
     where id = '33330000-0000-0000-0000-000000000011' $$,
  '23P01',
  null,
  'A second appointment in the same room at the same time is rejected (exclusion constraint)'
);

select * from finish();

rollback;
