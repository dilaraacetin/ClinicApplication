-- ===========================================================================
-- Business rule tests (pgTAP) — triggers and RPCs
--
-- Run with:  supabase test db
--
-- Coverage: package decrement, appointment completion, overtime generation,
-- read auditing and recurring appointment series.
-- ===========================================================================

begin;

create extension if not exists pgtap with schema extensions;

select plan(20);

-- ---------------------------------------------------------------------------
-- 1) Finalising a session note decrements the package and completes the appointment
--
-- Oğuz Erdem has a planned appointment with Emre Kaya today at 16:00
-- (33330000-…-15) and has used 14 of the 20 sessions in his package.
-- ---------------------------------------------------------------------------
select is(
  (select used_sessions from public.patient_packages
   where id = '22220000-0000-0000-0000-000000000013'),
  14,
  'Baseline: 14 sessions used in Oğuz Erdem''s package'
);

select is(
  (select status from public.appointments
   where id = '33330000-0000-0000-0000-000000000015'),
  'planned',
  'Baseline: the appointment is planned'
);

insert into public.session_notes
  (clinic_id, appointment_id, patient_id, author_id,
   subjective, objective, assessment, plan, status)
values
  ('c1111111-1111-1111-1111-111111111111',
   '33330000-0000-0000-0000-000000000015',
   '11110000-0000-0000-0000-000000000013',
   'b0000000-0000-0000-0000-000000000002',
   'test', 'test', 'test', 'test', 'final');

select is(
  (select used_sessions from public.patient_packages
   where id = '22220000-0000-0000-0000-000000000013'),
  15,
  'Saving a final note decrements the package (14 -> 15)'
);

select is(
  (select status from public.appointments
   where id = '33330000-0000-0000-0000-000000000015'),
  'completed',
  'Saving a final note completes the appointment'
);

select is(
  (select finalized_at is not null from public.session_notes
   where appointment_id = '33330000-0000-0000-0000-000000000015'),
  true,
  'The final note''s timestamp is stamped by the server'
);

-- A second note for the same appointment is impossible, so no double decrement.
select throws_ok(
  $$ insert into public.session_notes
       (clinic_id, appointment_id, patient_id, author_id, subjective, status)
     values ('c1111111-1111-1111-1111-111111111111',
             '33330000-0000-0000-0000-000000000015',
             '11110000-0000-0000-0000-000000000013',
             'b0000000-0000-0000-0000-000000000002', 'ikinci', 'final') $$,
  '23505',
  null,
  'A second session note cannot be written for one appointment (double decrement blocked)'
);

-- ---------------------------------------------------------------------------
-- 2) Exhausted package: the last decrement marks the package 'completed'
--
-- Zehra Aydın has used 9 of 10 sessions; because today's appointment is
-- cancelled, one is created by hand and its note finalised.
-- ---------------------------------------------------------------------------

-- The result must hold even when the test runs at the weekend, so Zeynep
-- Arslan's schedule for today is pinned to end at 19:00.
-- (The whole file closes with a rollback; the seed data is never changed.)
insert into public.work_schedules (clinic_id, therapist_id, weekday, starts_at, ends_at)
values ('c1111111-1111-1111-1111-111111111111',
        'b0000000-0000-0000-0000-000000000003',
        extract(dow from current_date)::int, '10:00', '19:00')
on conflict (therapist_id, weekday) do update set ends_at = '19:00';

insert into public.appointments
  (id, clinic_id, patient_id, therapist_id, room_id, starts_at, ends_at, status)
values
  ('44440000-0000-0000-0000-000000000001',
   'c1111111-1111-1111-1111-111111111111',
   '11110000-0000-0000-0000-000000000005',
   'b0000000-0000-0000-0000-000000000003',
   'e0000000-0000-0000-0000-000000000022',
   (current_date + '19:00'::time) at time zone 'Europe/Istanbul',
   (current_date + '20:00'::time) at time zone 'Europe/Istanbul',
   'planned');

insert into public.session_notes
  (clinic_id, appointment_id, patient_id, author_id, subjective, status)
values
  ('c1111111-1111-1111-1111-111111111111',
   '44440000-0000-0000-0000-000000000001',
   '11110000-0000-0000-0000-000000000005',
   'b0000000-0000-0000-0000-000000000003', 'son seans', 'final');

select is(
  (select status from public.patient_packages
   where id = '22220000-0000-0000-0000-000000000005'),
  'completed',
  'The final decrement marks the package ''completed'''
);

-- ---------------------------------------------------------------------------
-- 3) Overtime: a session ending after the scheduled end generates a record
--
-- Zeynep Arslan's schedule ends at 19:00; when the 19:00-20:00 appointment above
-- becomes 'completed' via a final note, a pending +60 min record is created.
-- ---------------------------------------------------------------------------
select is(
  (select minutes from public.overtime_records
   where source_appointment_id = '44440000-0000-0000-0000-000000000001'),
  60,
  'A session past the scheduled end generates +60 min of overtime'
);

select is(
  (select status from public.overtime_records
   where source_appointment_id = '44440000-0000-0000-0000-000000000001'),
  'pending',
  'The generated overtime record awaits admin approval'
);

-- ---------------------------------------------------------------------------
-- 4) Read auditing — the RPC called when a patient detail screen opens
-- ---------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-0000-0000-000000000002","role":"authenticated"}';

select lives_ok(
  $$ select public.log_patient_access('11110000-0000-0000-0000-000000000001') $$,
  'log_patient_access succeeds for a patient the user can access'
);

reset role;

select is(
  (select count(*)::int from public.audit_logs
   where action = 'read'
     and entity = 'patients'
     and entity_id = '11110000-0000-0000-0000-000000000001'
     and actor_id = 'b0000000-0000-0000-0000-000000000002'),
  1,
  'Access to a patient record is recorded in audit_logs as ''read'''
);

-- ---------------------------------------------------------------------------
-- 5) Recurring series — a conflicting slot is skipped and the series continues
--
-- A 3-day series is created for Pınar Ateş with Deniz Öztürk in K2·S1 starting
-- today; today's 17:00 is already taken in that room (Emir Bal), so it is skipped.
-- ---------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-0000-0000-000000000006","role":"authenticated"}';

create temp table series_result as
select * from public.create_appointment_series(
  '11110000-0000-0000-0000-000000000020',
  'b0000000-0000-0000-0000-000000000004',
  'e0000000-0000-0000-0000-000000000021',
  current_date,
  '17:00',
  60,
  null,
  3
);

reset role;

select is(
  (select count(*)::int from series_result),
  3,
  'The series reports all 3 requested slots'
);

select is(
  (select count(*)::int from series_result where created),
  2,
  'The busy slot is skipped and the remaining 2 appointments are created'
);

select is(
  (select reason from series_result where not created),
  'Bu saatte salon veya terapist dolu.',
  'The skipped slot is reported back with an understandable reason'
);

-- ---------------------------------------------------------------------------
-- 6) Room capacity is honoured
--
-- K1·S1 holds one session by default, so the 09:00 slot is full. Raising the
-- capacity to 2 must open a second seat — and only a second one.
--
-- The times below are anchored to the clinic's timezone, exactly as the seed
-- writes them. A bare `current_date + time '09:00'` is read in the session's
-- timezone (UTC in the test container), which lands three hours away from the
-- seeded 09:00 appointment and silently overlaps nothing.
-- ---------------------------------------------------------------------------
reset role;

update public.rooms
set capacity = 2
where id = 'e0000000-0000-0000-0000-000000000011';

select lives_ok(
  $$ insert into public.appointments
       (clinic_id, patient_id, therapist_id, room_id, starts_at, ends_at)
     values ('c1111111-1111-1111-1111-111111111111',
             '11110000-0000-0000-0000-000000000011',
             'b0000000-0000-0000-0000-000000000003',
             'e0000000-0000-0000-0000-000000000011',
             (current_date + time '09:00') at time zone 'Europe/Istanbul',
             (current_date + time '10:00') at time zone 'Europe/Istanbul') $$,
  'A room with capacity 2 accepts a second concurrent session'
);

select throws_ok(
  $$ insert into public.appointments
       (clinic_id, patient_id, therapist_id, room_id, starts_at, ends_at)
     values ('c1111111-1111-1111-1111-111111111111',
             '11110000-0000-0000-0000-000000000012',
             'b0000000-0000-0000-0000-000000000005',
             'e0000000-0000-0000-0000-000000000011',
             (current_date + time '09:00') at time zone 'Europe/Istanbul',
             (current_date + time '10:00') at time zone 'Europe/Istanbul') $$,
  '23P01',
  null,
  'A third concurrent session is rejected once capacity is reached'
);

-- ---------------------------------------------------------------------------
-- 6b) A therapist is capacity 1, whatever the room holds
--
-- The room rule counts seats; the therapist rule does not, and must not. The
-- dashboard relies on this: a therapist only ever sees their own appointments,
-- so "the session in progress" is unambiguous for them and the app can jump
-- straight to it instead of asking which one.
-- ---------------------------------------------------------------------------
select lives_ok(
  $$ insert into public.appointments
       (clinic_id, patient_id, therapist_id, room_id, starts_at, ends_at)
     values ('c1111111-1111-1111-1111-111111111111',
             '11110000-0000-0000-0000-000000000013',
             'b0000000-0000-0000-0000-000000000004',
             'e0000000-0000-0000-0000-000000000021',
             (current_date + 30 + time '15:00') at time zone 'Europe/Istanbul',
             (current_date + 30 + time '16:00') at time zone 'Europe/Istanbul') $$,
  'A therapist can be booked into a free slot'
);

select throws_ok(
  $$ insert into public.appointments
       (clinic_id, patient_id, therapist_id, room_id, starts_at, ends_at)
     values ('c1111111-1111-1111-1111-111111111111',
             '11110000-0000-0000-0000-000000000014',
             'b0000000-0000-0000-0000-000000000004',
             'e0000000-0000-0000-0000-000000000022',
             (current_date + 30 + time '15:00') at time zone 'Europe/Istanbul',
             (current_date + 30 + time '16:00') at time zone 'Europe/Istanbul') $$,
  '23P01',
  null,
  'The same therapist cannot run two sessions at once, even in different rooms'
);

-- ---------------------------------------------------------------------------
-- 7) Overtime survives a session that runs past midnight
--
-- Comparing clock times made an end of 00:30 look like it came BEFORE an 18:00
-- schedule end, so the record was silently dropped. The shift is anchored on
-- the session start instead.
-- ---------------------------------------------------------------------------
delete from public.work_schedules
where therapist_id = 'b0000000-0000-0000-0000-000000000003'
  and weekday = extract(dow from current_date)::int;

insert into public.work_schedules (clinic_id, therapist_id, weekday, starts_at, ends_at)
values ('c1111111-1111-1111-1111-111111111111',
        'b0000000-0000-0000-0000-000000000003',
        extract(dow from current_date)::int, time '09:00', time '18:00');

insert into public.appointments
  (id, clinic_id, patient_id, therapist_id, room_id, starts_at, ends_at, status)
values ('44440000-0000-0000-0000-000000000099',
        'c1111111-1111-1111-1111-111111111111',
        '11110000-0000-0000-0000-000000000011',
        'b0000000-0000-0000-0000-000000000003',
        'e0000000-0000-0000-0000-000000000012',
        (current_date + time '23:30') at time zone 'Europe/Istanbul',
        (current_date + 1 + time '00:30') at time zone 'Europe/Istanbul',
        'completed');

select is(
  (select minutes from public.overtime_records
   where source_appointment_id = '44440000-0000-0000-0000-000000000099'),
  390,
  'A session ending after midnight still generates overtime (18:00 -> 00:30)'
);

select is(
  (select work_date from public.overtime_records
   where source_appointment_id = '44440000-0000-0000-0000-000000000099'),
  current_date,
  'Overtime past midnight is attributed to the shift it started in'
);

select * from finish();

rollback;
