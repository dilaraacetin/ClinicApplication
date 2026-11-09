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

select plan(39);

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

-- ---------------------------------------------------------------------------
-- 8) A payment cannot exceed the package it pays for (finding B7b)
--
-- Package …10 costs 12.000 TL and has 6.000 TL paid against it. Before the
-- guard, the amount was validated as "a finite number greater than zero" and
-- nothing else, so a mistyped 999999 went straight in and the patient's
-- balance went deeply negative.
-- ---------------------------------------------------------------------------
select is(
  (select coalesce(sum(amount), 0) from public.payments
   where patient_package_id = '22220000-0000-0000-0000-000000000010'),
  6000.00,
  'Baseline: 6.000 TL of the 12.000 TL package is paid'
);

select throws_ok(
  $$ insert into public.payments
       (clinic_id, patient_package_id, amount, method, received_by)
     values ('c1111111-1111-1111-1111-111111111111',
             '22220000-0000-0000-0000-000000000010', 7000, 'cash',
             'b0000000-0000-0000-0000-000000000006') $$,
  '23514',
  null,
  'A payment above the outstanding amount is refused'
);

select lives_ok(
  $$ insert into public.payments
       (clinic_id, patient_package_id, amount, method, received_by)
     values ('c1111111-1111-1111-1111-111111111111',
             '22220000-0000-0000-0000-000000000010', 6000, 'cash',
             'b0000000-0000-0000-0000-000000000006') $$,
  'A payment for exactly the outstanding amount is accepted'
);

select throws_ok(
  $$ insert into public.payments
       (clinic_id, patient_package_id, amount, method, received_by)
     values ('c1111111-1111-1111-1111-111111111111',
             '22220000-0000-0000-0000-000000000010', 1, 'cash',
             'b0000000-0000-0000-0000-000000000006') $$,
  '23514',
  null,
  'Once a package is settled, even 1 TL more is refused'
);

-- ---------------------------------------------------------------------------
-- 8b) The same payment written twice (finding B7a)
--
-- Not a double tap — the button disables itself while the write is in flight.
-- This is the mobile client's `mutations: { retry: 1 }`: the INSERT lands, the
-- response is lost on the clinic's wifi, and the retry sends the identical
-- write again. The key is generated when the payment form opens, so the retry
-- carries the same one and collides here instead of recording the payment
-- twice.
-- ---------------------------------------------------------------------------
select lives_ok(
  $$ insert into public.payments
       (clinic_id, patient_package_id, amount, method, received_by, idempotency_key)
     values ('c1111111-1111-1111-1111-111111111111',
             '22220000-0000-0000-0000-000000000020', 2000, 'card',
             'b0000000-0000-0000-0000-000000000006',
             'aaaa0000-0000-0000-0000-00000000aaaa') $$,
  'A payment carrying an idempotency key is accepted'
);

select throws_ok(
  $$ insert into public.payments
       (clinic_id, patient_package_id, amount, method, received_by, idempotency_key)
     values ('c1111111-1111-1111-1111-111111111111',
             '22220000-0000-0000-0000-000000000020', 2000, 'card',
             'b0000000-0000-0000-0000-000000000006',
             'aaaa0000-0000-0000-0000-00000000aaaa') $$,
  '23505',
  null,
  'The retry of that payment is rejected rather than recorded again'
);

-- The index is partial, so rows without a key — anything written before the
-- column existed — do not collide with each other.
select lives_ok(
  $$ insert into public.payments
       (clinic_id, patient_package_id, amount, method, received_by)
     values ('c1111111-1111-1111-1111-111111111111',
             '22220000-0000-0000-0000-000000000020', 1000, 'cash',
             'b0000000-0000-0000-0000-000000000006'),
            ('c1111111-1111-1111-1111-111111111111',
             '22220000-0000-0000-0000-000000000020', 1000, 'cash',
             'b0000000-0000-0000-0000-000000000006') $$,
  'Two payments without a key are still two payments'
);

-- ---------------------------------------------------------------------------
-- 9) A cancelled appointment must not cost the patient a session (finding B8)
--
-- Finalising a note used to skip the appointment update for a cancelled
-- appointment — politely, with a comment saying so — and decrement the
-- package anyway. The patient lost a paid session for a visit that never
-- happened, every time.
--
-- Appointment …12 is planned, and its patient's package …12 has 1 of 10 used.
-- ---------------------------------------------------------------------------
select lives_ok(
  $$ update public.appointments set status = 'cancelled', cancelled_reason = 'Hasta aradı'
     where id = '33330000-0000-0000-0000-000000000012' $$,
  'A planned appointment can still be cancelled'
);

-- The rule is about finalising, not about writing. A therapist who was part
-- way through a note keeps it.
select lives_ok(
  $$ insert into public.session_notes
       (clinic_id, appointment_id, patient_id, author_id, subjective, status)
     values ('c1111111-1111-1111-1111-111111111111',
             '33330000-0000-0000-0000-000000000012',
             '11110000-0000-0000-0000-000000000012',
             'b0000000-0000-0000-0000-000000000002', 'yarım kalan not', 'draft') $$,
  'A draft note may still be written for a cancelled appointment'
);

select throws_ok(
  $$ update public.session_notes set status = 'final'
     where appointment_id = '33330000-0000-0000-0000-000000000012' $$,
  '23514',
  'İptal edilmiş randevunun notu kesinleştirilemez.',
  'That note cannot be finalised while the appointment is cancelled'
);

select is(
  (select used_sessions from public.patient_packages
   where id = '22220000-0000-0000-0000-000000000012'),
  1,
  'The refused finalisation left the package untouched (1 of 10 still used)'
);

-- The other order: a note finalised first, then someone tries to cancel.
select lives_ok(
  $$ insert into public.session_notes
       (clinic_id, appointment_id, patient_id, author_id, subjective, status)
     values ('c1111111-1111-1111-1111-111111111111',
             '33330000-0000-0000-0000-000000000013',
             '11110000-0000-0000-0000-000000000014',
             'b0000000-0000-0000-0000-000000000002', 'tamamlandı', 'final') $$,
  'A note on a planned appointment still finalises normally'
);

select is(
  (select status from public.appointments
   where id = '33330000-0000-0000-0000-000000000013'),
  'completed',
  'Finalising completes the appointment, as before'
);

-- `completed` is only ever written by that trigger, so it means a signed
-- clinical note exists. Undoing the appointment without undoing the note
-- would leave the package one session short.
select throws_ok(
  $$ update public.appointments set status = 'cancelled'
     where id = '33330000-0000-0000-0000-000000000013' $$,
  '23514',
  'Seans notu yazılmış randevu iptal edilemez. Gerekiyorsa nota düzeltme eki ekleyin.',
  'A completed appointment cannot be cancelled afterwards'
);

-- ---------------------------------------------------------------------------
-- 10) The monthly chart's range is bounded (finding B13-d)
--
-- p_months went straight into date arithmetic, so a large value walked off the
-- end of the calendar: 100000 raised `22008 timestamp out of range`.
-- ---------------------------------------------------------------------------
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-0000-0000-000000000001","role":"authenticated"}';

select lives_ok(
  $$ select * from public.get_monthly_revenue(100000) $$,
  'An absurd month count no longer runs off the end of the calendar'
);

select is(
  (select count(*)::int from public.get_monthly_revenue(100000)),
  36,
  'It is clamped to three years, which is already more than the chart can show'
);

select is(
  (select count(*)::int from public.get_monthly_revenue(0)),
  1,
  'And zero still returns the current month rather than nothing'
);

-- ---------------------------------------------------------------------------
-- 11) A clinic can be deleted (finding B15)
--
-- It could not be, and the reason was circular: the audit trigger wrote a row
-- FOR the delete, that row carried the clinic_id, and audit_logs.clinic_id
-- references clinics. Nothing in the app deletes a clinic, so nobody hit it —
-- until a clinic has to be offboarded, which a KVKK erasure request can force.
--
-- This asserts the database no longer refuses on a technicality. It does not
-- make deletion safe: real offboarding exports the records first.
-- ---------------------------------------------------------------------------
reset role;

insert into public.clinics (id, name, timezone)
values ('cdddddd0-0000-0000-0000-00000000dddd', 'Silinecek Klinik', 'Europe/Istanbul');

select lives_ok(
  $$ delete from public.clinics where id = 'cdddddd0-0000-0000-0000-00000000dddd' $$,
  'A clinic can be deleted instead of failing on its own audit entry'
);

select is_empty(
  $$ select 1 from public.clinics where id = 'cdddddd0-0000-0000-0000-00000000dddd' $$,
  'And it is actually gone'
);

select * from finish();

rollback;
