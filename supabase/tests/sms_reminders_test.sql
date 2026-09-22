-- ===========================================================================
-- SMS reminders (pgTAP)
--
-- Run with:  supabase test db
--
-- The point of these tests is the privacy rule: a reminder may carry a name, a
-- time and the clinic name, and nothing else. Everything the edge function can
-- see comes from get_reminder_targets, so that is where the rule is tested.
-- ===========================================================================

begin;

create extension if not exists pgtap with schema extensions;

select plan(15);

-- ---------------------------------------------------------------------------
-- 1) Phone masking
-- ---------------------------------------------------------------------------
select is(public.mask_phone('0532 111 22 01'), '0532 *** ** 01', 'A number is masked to its operator code and last two digits');
select is(public.mask_phone('123'), '***', 'A number too short to mask is hidden entirely');
select is(public.mask_phone(null), '—', 'A missing number masks to a dash, not to NULL');

-- ---------------------------------------------------------------------------
-- 2) get_reminder_targets returns only what a reminder may contain
--
-- If someone adds diagnosis or therapist to the function later, this fails.
-- ---------------------------------------------------------------------------
-- proargmodes 't' picks out the function's RETURNS TABLE columns, leaving the
-- p_date input argument behind.
select bag_eq(
  $$ select arg.name::text
     from pg_proc p
     join pg_namespace n on n.oid = p.pronamespace
     cross join lateral unnest(p.proargnames, p.proargmodes) as arg(name, mode)
     where n.nspname = 'public'
       and p.proname = 'get_reminder_targets'
       and arg.mode = 't' $$,
  $$ values ('appointment_id'), ('clinic_id'), ('clinic_name'), ('patient_id'),
            ('patient_name'), ('phone'), ('phone_masked'), ('starts_at'), ('local_time') $$,
  'get_reminder_targets exposes no column beyond name, phone, time and clinic'
);

-- ---------------------------------------------------------------------------
-- 3) Who gets a reminder
-- ---------------------------------------------------------------------------
select isnt_empty(
  $$ select 1 from public.get_reminder_targets(current_date) $$,
  'Today''s planned appointments are reminder targets'
);

select is_empty(
  $$ select 1 from public.get_reminder_targets(current_date) t
     join public.appointments a on a.id = t.appointment_id
     where a.status <> 'planned' $$,
  'Cancelled and completed appointments are never texted'
);

-- A patient without a usable number cannot be reminded.
create temp table reminder_before as
select count(*)::int as n from public.get_reminder_targets(current_date);

update public.patients set phone = null
where id = (
  select t.patient_id from public.get_reminder_targets(current_date) t limit 1
);

select is(
  (select count(*)::int from public.get_reminder_targets(current_date)),
  (select n - 1 from reminder_before),
  'A patient with no phone number drops out of the list'
);

-- ---------------------------------------------------------------------------
-- 4) A reminder is sent once
-- ---------------------------------------------------------------------------
insert into public.sms_logs
  (clinic_id, appointment_id, patient_id, phone_masked, message, status, provider)
select
  t.clinic_id, t.appointment_id, t.patient_id, t.phone_masked,
  'Sayın ' || t.patient_name || ', yarın ' || t.local_time
    || ' randevunuz bulunmaktadır. ' || t.clinic_name,
  'sent', 'dry-run'
from public.get_reminder_targets(current_date) t
limit 1;

select is(
  (select count(*)::int from public.get_reminder_targets(current_date)),
  (select n - 2 from reminder_before),
  'An appointment already texted is not offered again'
);

-- The unique index is what makes a double-fired cron run harmless.
select throws_ok(
  $$ insert into public.sms_logs
       (clinic_id, appointment_id, patient_id, phone_masked, message, status)
     select clinic_id, appointment_id, patient_id, phone_masked, message, 'sent'
     from public.sms_logs limit 1 $$,
  '23505',
  null,
  'A second successful send for the same appointment is rejected'
);

-- A failed attempt does not block a retry.
select lives_ok(
  $$ insert into public.sms_logs
       (clinic_id, appointment_id, patient_id, phone_masked, message, status, error)
     select clinic_id, appointment_id, patient_id, phone_masked, message, 'failed', 'test'
     from public.sms_logs where status = 'sent' limit 1 $$,
  'A failed attempt can be recorded alongside a successful one'
);

-- ---------------------------------------------------------------------------
-- 5) No health data reaches the message
-- ---------------------------------------------------------------------------
select is_empty(
  $$ select 1
     from public.sms_logs s
     join public.patients p on p.id = s.patient_id
     where p.diagnosis is not null
       and s.message ilike '%' || p.diagnosis || '%' $$,
  'No diagnosis appears in a reminder'
);

select is_empty(
  $$ select 1
     from public.sms_logs s
     where exists (
       select 1 from public.profiles pr
       where s.message ilike '%' || pr.full_name || '%'
     ) $$,
  'No therapist name appears in a reminder'
);

-- ---------------------------------------------------------------------------
-- 6) Access control
-- ---------------------------------------------------------------------------
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-0000-0000-000000000001","role":"authenticated"}';

select isnt_empty(
  $$ select 1 from public.sms_logs $$,
  'The admin can read the send history'
);

select throws_ok(
  $$ select public.get_reminder_targets(current_date) $$,
  '42501',
  null,
  'A signed-in user cannot call get_reminder_targets — it is service role only'
);

reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-0000-0000-000000000002","role":"authenticated"}';

select is_empty(
  $$ select 1 from public.sms_logs $$,
  'A therapist cannot read the send history'
);

select * from finish();

rollback;
