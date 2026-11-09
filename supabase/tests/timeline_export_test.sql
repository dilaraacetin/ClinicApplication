-- ===========================================================================
-- Patient timeline, measurements and report export (pgTAP)
--
-- Run with:  supabase test db
--
-- Written against the acceptance criteria in docs/03-TIMELINE-PDF.md § 5.
-- ===========================================================================

begin;

create extension if not exists pgtap with schema extensions;

select plan(27);

-- Ayşe Yılmaz — the seeded patient with a full history.
-- Deniz Koç — a patient Emre Kaya has no access to.

-- ---------------------------------------------------------------------------
-- 1) Measurements: the unit has to match the kind
-- ---------------------------------------------------------------------------
select throws_ok(
  $$ insert into public.patient_measurements (clinic_id, patient_id, kind, value, unit)
     values ('c1111111-1111-1111-1111-111111111111',
             '11110000-0000-0000-0000-000000000001', 'weight', 70, 'cm') $$,
  'P0001',
  null,
  'A weight recorded in centimetres is rejected'
);

select throws_ok(
  $$ insert into public.patient_measurements (clinic_id, patient_id, kind, value, unit)
     values ('c1111111-1111-1111-1111-111111111111',
             '11110000-0000-0000-0000-000000000001', 'pain_score', 12, '0-10') $$,
  'P0001',
  null,
  'A pain score above 10 is rejected'
);

select lives_ok(
  $$ insert into public.patient_measurements (clinic_id, patient_id, kind, value, unit)
     values ('c1111111-1111-1111-1111-111111111111',
             '11110000-0000-0000-0000-000000000001', 'weight', 72.5, 'kg') $$,
  'A well-formed measurement is accepted'
);

-- Measurements are patient data, so a write is audited like any other.
select isnt_empty(
  $$ select 1 from public.audit_logs
     where entity = 'patient_measurements' and action = 'insert' $$,
  'Recording a measurement is written to the audit log'
);

-- ---------------------------------------------------------------------------
-- 2) Timeline: one call, every event type, newest first
-- ---------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-0000-0000-000000000001","role":"authenticated"}';

select isnt_empty(
  $$ select 1 from public.get_patient_timeline('11110000-0000-0000-0000-000000000001') $$,
  'The timeline returns events for a patient with history'
);

select bag_has(
  $$ select distinct event_type::text
     from public.get_patient_timeline('11110000-0000-0000-0000-000000000001') $$,
  $$ values ('registered'), ('assessment'), ('package_purchased'),
            ('session_completed'), ('measurement') $$,
  'Every event type the patient has is represented'
);

select is(
  (select count(*)::int from (
     select occurred_at,
            lag(occurred_at) over () as previous
     from public.get_patient_timeline('11110000-0000-0000-0000-000000000001')
   ) ordered
   where previous is not null and occurred_at > previous),
  0,
  'Events come back newest first, with no ordering gaps'
);

-- Same-day measurements are one event, not three rows pushing the history down.
select cmp_ok(
  (select max(jsonb_array_length(payload -> 'items'))::int
   from public.get_patient_timeline('11110000-0000-0000-0000-000000000001')
   where event_type = 'measurement'),
  '>=',
  2,
  'Measurements taken on the same day are grouped into one event'
);

-- The card shows an opening line, not the whole note.
select cmp_ok(
  (select length(payload ->> 'subjective')
   from public.get_patient_timeline('11110000-0000-0000-0000-000000000001')
   where event_type = 'session_completed'
   limit 1),
  '<=',
  80,
  'A session event carries only a short excerpt of the note'
);

select isnt_empty(
  $$ select 1 from public.get_patient_timeline('11110000-0000-0000-0000-000000000001')
     where event_type = 'session_completed'
       and payload ->> 'session_number' is not null
       and payload ->> 'therapist_name' is not null $$,
  'A session event carries its number and the therapist who gave it'
);

-- ---------------------------------------------------------------------------
-- 3) Viewing the timeline is audited
--
-- The counts below are deltas, not totals: a development database that has
-- been clicked through already carries audit rows, and the test must not
-- depend on how many.
-- ---------------------------------------------------------------------------
create temp table audit_before as
select
  (select count(*)::int from public.audit_logs
   where action = 'read' and meta ->> 'source' = 'timeline_view') as timeline_views,
  (select count(*)::int from public.audit_logs where action = 'export') as exports;

select lives_ok(
  $$ select public.log_patient_timeline_view('11110000-0000-0000-0000-000000000001') $$,
  'Opening the timeline can be logged'
);

select is(
  (select count(*)::int from public.audit_logs
   where action = 'read'
     and entity = 'patients'
     and meta ->> 'source' = 'timeline_view')
  - (select timeline_views from audit_before),
  1,
  'The timeline view lands in the audit log as timeline_view'
);

-- ---------------------------------------------------------------------------
-- 4) Export: audited, and closed to the wrong role
-- ---------------------------------------------------------------------------
select lives_ok(
  $$ select public.log_patient_export('11110000-0000-0000-0000-000000000001', false) $$,
  'An admin can log a report export'
);

select is(
  (select meta ->> 'include_financials' from public.audit_logs
   where action = 'export' order by at desc limit 1),
  'false',
  'The audit entry records whether financials were included'
);

select is(
  (select count(*)::int from public.audit_logs where action = 'export')
  - (select exports from audit_before),
  1,
  'Every export produces exactly one audit entry'
);

-- ---------------------------------------------------------------------------
-- 4b) Patient and report numbering
--
-- The printed report identifies the patient as "2026-0184" and the export
-- itself as "2026-0184-R07", so both have to be stable and sequential.
-- ---------------------------------------------------------------------------
select matches(
  public.patient_display_no('11110000-0000-0000-0000-000000000001'),
  '^[0-9]{4}-[0-9]{4}$',
  'patient_display_no reads as year-number, zero padded'
);

-- The first patient in the seed is number 1, not a random value.
select is(
  (select patient_number from public.patients
   where id = '11110000-0000-0000-0000-000000000001'),
  1,
  'The first registered patient carries number 1'
);

-- Two exports of the same patient are R-numbered in order. Three exports have
-- already been logged above (one here, two by earlier sections), so this asks
-- only that the number moves.
select matches(
  public.log_patient_export('11110000-0000-0000-0000-000000000001', false),
  '^[0-9]{4}-[0-9]{4}-R[0-9]{2}$',
  'log_patient_export hands back a report number'
);

select cmp_ok(
  (select public.log_patient_export('11110000-0000-0000-0000-000000000001', false)),
  '>',
  (select meta ->> 'sequence' from public.audit_logs
   where action = 'export' and entity_id = '11110000-0000-0000-0000-000000000001'
   order by at desc offset 1 limit 1),
  'Each export of the same patient gets a higher report number than the last'
);

-- Numbering is per clinic: a second clinic starts again at 1 rather than
-- continuing the first clinic's run.
reset role;

insert into public.clinics (id, name) values
  ('c2222222-2222-2222-2222-222222222222', 'İkinci Klinik');

insert into public.patients (clinic_id, full_name)
values ('c2222222-2222-2222-2222-222222222222', 'Yeni Hasta');

select is(
  (select patient_number from public.patients
   where clinic_id = 'c2222222-2222-2222-2222-222222222222'),
  1,
  'A second clinic numbers its patients from one, independently of the first'
);

-- ---------------------------------------------------------------------------
-- 5) A therapist sees their own patients and nobody else's
-- ---------------------------------------------------------------------------
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-0000-0000-000000000002","role":"authenticated"}';

select isnt_empty(
  $$ select 1 from public.get_patient_timeline('11110000-0000-0000-0000-000000000001') $$,
  'A therapist can load the timeline of a patient they treat'
);

select is_empty(
  $$ select 1 from public.get_patient_timeline('11110000-0000-0000-0000-000000000011') $$,
  'A therapist gets nothing for a patient they have no access to'
);

select throws_ok(
  $$ select public.log_patient_export('11110000-0000-0000-0000-000000000011', false) $$,
  'P0001',
  'Hasta bulunamadı.',
  'A therapist cannot export a patient they have no access to'
);

select is_empty(
  $$ select 1 from public.patient_measurements
     where patient_id = '11110000-0000-0000-0000-000000000011' $$,
  'A therapist cannot read measurements of a patient they have no access to'
);

-- ---------------------------------------------------------------------------
-- 6) Reception can measure, but cannot export a history
-- ---------------------------------------------------------------------------
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-0000-0000-000000000006","role":"authenticated"}';

select lives_ok(
  $$ insert into public.patient_measurements
       (clinic_id, patient_id, recorded_by, kind, value, unit)
     values ('c1111111-1111-1111-1111-111111111111',
             '11110000-0000-0000-0000-000000000001',
             'b0000000-0000-0000-0000-000000000006', 'weight', 71.0, 'kg') $$,
  'Reception can record a measurement taken at the desk'
);

select throws_ok(
  $$ select public.log_patient_export('11110000-0000-0000-0000-000000000001', false) $$,
  'P0001',
  'Bu rol hasta raporu dışa aktaramaz.',
  'Reception cannot export a patient report'
);

-- ---------------------------------------------------------------------------
-- A measurement is signed by whoever took it (finding B13-a)
--
-- recorded_by came straight from the request, so a therapist could file a
-- measurement under reception's name. That is not only a wrong byline:
-- patient_measurements_update keys on recorded_by, so it handed the right to
-- edit the row to somebody who never took it.
--
-- The honest client already sends its own id, so stamping changes nothing for
-- the app and removes the choice from a crafted request.
-- ---------------------------------------------------------------------------
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-0000-0000-000000000002","role":"authenticated"}';

insert into public.patient_measurements (clinic_id, patient_id, kind, value, unit, recorded_by)
values ('c1111111-1111-1111-1111-111111111111',
        '11110000-0000-0000-0000-000000000013',
        'pain_score', 4, '0-10',
        -- Reception's id, deliberately. Before the stamp this was accepted.
        'b0000000-0000-0000-0000-000000000006');

select is(
  (select recorded_by from public.patient_measurements
   where patient_id = '11110000-0000-0000-0000-000000000013'
     and kind = 'pain_score' and value = 4),
  'b0000000-0000-0000-0000-000000000002',
  'The measurement is recorded against the therapist who wrote it, not the name they sent'
);

select * from finish();

rollback;
