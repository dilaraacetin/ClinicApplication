-- ===========================================================================
-- RLS and access-control tests (pgTAP). Rely on the seed data and impersonate
-- users via request.jwt.claims. RLS filters a blocked SELECT/UPDATE instead of
-- raising, so "cannot see/change" tests assert an empty result or an unchanged
-- value; only an INSERT violation raises.
-- ===========================================================================

begin;

create extension if not exists pgtap with schema extensions;

select plan(35);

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

-- No UPDATE policy for a therapist: the update touches no rows.
update public.overtime_records
set status = 'approved'
where therapist_id = 'b0000000-0000-0000-0000-000000000002';

select is(
  (select status from public.overtime_records
   where therapist_id = 'b0000000-0000-0000-0000-000000000002' limit 1),
  'pending',
  'Therapist CANNOT approve their own overtime'
);

-- can_access_patient() keys off "has a non-cancelled appointment", so booking
-- or re-pointing one would let a therapist grant themselves access.
select throws_ok(
  $$ insert into public.appointments
       (clinic_id, patient_id, therapist_id, room_id, starts_at, ends_at)
     values ('c1111111-1111-1111-1111-111111111111',
             '11110000-0000-0000-0000-000000000011',
             'b0000000-0000-0000-0000-000000000002',
             'e0000000-0000-0000-0000-000000000011',
             (current_date + 40) + time '09:00',
             (current_date + 40) + time '10:00') $$,
  '42501',
  null,
  'Therapist CANNOT book an appointment for an unrelated patient'
);

select throws_ok(
  $$ update public.appointments
     set patient_id = '11110000-0000-0000-0000-000000000011'
     where id = '33330000-0000-0000-0000-000000000001' $$,
  '42501',
  null,
  'Therapist CANNOT re-point their own appointment at an unrelated patient'
);

-- The patients_update policy only guards clinic_id, so the column restriction
-- lives in a trigger. primary_therapist_id would turn substitute access into
-- permanent ownership; is_active would hide the patient from the whole clinic.
select throws_ok(
  $$ update public.patients set is_active = false
     where id = '11110000-0000-0000-0000-000000000001' $$,
  'P0001',
  'A therapist may only update a patient''s clinical fields (diagnosis, initial_assessment, notes).',
  'Therapist CANNOT change a patient''s non-clinical columns'
);

-- log_patient_access is security definer, so it has to check access itself;
-- otherwise the audit log can be seeded with reads that never happened.
select throws_ok(
  $$ select public.log_patient_access('11110000-0000-0000-0000-000000000011') $$,
  'P0001',
  'Patient not found.',
  'log_patient_access refuses a patient the caller cannot read'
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
  'A second appointment in a full room at the same time is rejected'
);

-- An appointment decides who may read a patient record, so writing one is an
-- access-control event and has to reach the audit trail.
update public.appointments
set status = 'no_show'
where id = '33330000-0000-0000-0000-000000000012';

select isnt_empty(
  $$ select 1 from public.audit_logs
     where entity = 'appointments'
       and entity_id = '33330000-0000-0000-0000-000000000012' $$,
  'A change to an appointment is written to the audit log'
);

-- ---------------------------------------------------------------------------
-- Every policy calls its helpers once per query, not once per row
--
-- `clinic_id = current_clinic_id()` re-runs the function for every row scanned;
-- `(select current_clinic_id())` has no column reference, so it becomes an
-- InitPlan evaluated once. A slow policy breaks nothing visibly, hence this check.
-- can_access_patient takes the row's id and cannot be hoisted at all; policies
-- use the set form accessible_patient_ids() instead.
-- ---------------------------------------------------------------------------
select is_empty(
  $$ with stripped as (
       select tablename || '.' || policyname as policy,
              regexp_replace(
                coalesce(qual, '') || ' ' || coalesce(with_check, ''),
                'SELECT (current_clinic_id|current_profile_role|is_admin|current_profile_id|accessible_patient_ids)\(\)',
                '', 'g'
              ) as expr
       from pg_policies
       where schemaname = 'public'
     )
     select policy from stripped
     where expr ~ '(current_clinic_id|current_profile_role|current_profile_id|is_admin|can_access_patient)\(' $$,
  'No policy calls a helper function per row'
);

-- ---------------------------------------------------------------------------
-- is_admin() answers false, not NULL
--
-- For a caller with no active profile the comparison is NULL; `not NULL` is
-- NULL and `if NULL then raise` does not raise, so `if not public.is_admin()`
-- guards would let such a caller through.
-- ---------------------------------------------------------------------------
reset role;
set local role anon;

select is(
  public.is_admin(),
  false,
  'is_admin() is false for a caller with no profile, not NULL'
);

-- ---------------------------------------------------------------------------
-- Reports are admin-only
--
-- Enforced in the function: RLS alone would let a therapist read the figures
-- for their own patients.
-- ---------------------------------------------------------------------------
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-0000-0000-000000000002","role":"authenticated"}';

select throws_ok(
  $$ select * from public.get_revenue_summary(current_date - 30, current_date) $$,
  '42501',
  'Raporlar yalnızca yöneticiye açıktır.',
  'A therapist cannot read the revenue summary'
);

select throws_ok(
  $$ select * from public.get_monthly_revenue(6) $$,
  '42501',
  'Raporlar yalnızca yöneticiye açıktır.',
  'A therapist cannot read the monthly revenue chart'
);

reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-0000-0000-000000000001","role":"authenticated"}';

select lives_ok(
  $$ select * from public.get_revenue_summary(current_date - 30, current_date) $$,
  'An admin still reads the revenue summary'
);

select * from finish();

rollback;
