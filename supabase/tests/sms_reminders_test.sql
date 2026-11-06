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

select plan(51);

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
  $$ values ('appointment_id'), ('clinic_id'), ('clinic_name'), ('clinic_timezone'),
            ('patient_id'), ('patient_name'), ('phone'), ('phone_masked'),
            ('starts_at'), ('local_time') $$,
  'get_reminder_targets exposes no column beyond name, phone, time and clinic'
);

-- `reminder_candidates` is where the eligibility rules now live, so it is the
-- surface a diagnosis could be added to. Guard it exactly like the one above.
select bag_eq(
  $$ select arg.name::text
     from pg_proc p
     join pg_namespace n on n.oid = p.pronamespace
     cross join lateral unnest(p.proargnames, p.proargmodes) as arg(name, mode)
     where n.nspname = 'public'
       and p.proname = 'reminder_candidates'
       and arg.mode = 't' $$,
  $$ values ('appointment_id'), ('clinic_id'), ('clinic_name'), ('clinic_timezone'),
            ('patient_id'), ('patient_name'), ('phone'), ('phone_masked'),
            ('starts_at'), ('local_time'), ('queue_position') $$,
  'reminder_candidates exposes no column beyond name, phone, time and clinic'
);

-- No client role may reach the internal candidate list. Asserted as the service
-- role, because the superuser this file otherwise runs as ignores grants.
set local role service_role;

select throws_ok(
  $$ select public.reminder_candidates(current_date) $$,
  '42501',
  null,
  'reminder_candidates is internal: not even the service role calls it directly'
);

reset role;

-- ---------------------------------------------------------------------------
-- 2b) A patient who asked not to be texted
-- ---------------------------------------------------------------------------
create temp table before_opt_out as
select count(*)::int as n from public.get_reminder_targets(current_date);

update public.patients set sms_opt_out = true
where id = (select t.patient_id from public.get_reminder_targets(current_date) t limit 1);

select is(
  (select count(*)::int from public.get_reminder_targets(current_date)),
  (select n - 1 from before_opt_out),
  'A patient who opted out drops out of the reminder list'
);

select is_empty(
  $$ select 1 from public.get_reminder_targets(current_date) t
     join public.patients p on p.id = t.patient_id
     where p.sms_opt_out $$,
  'No opted-out patient is ever a target'
);

update public.patients set sms_opt_out = false;

-- ---------------------------------------------------------------------------
-- 2c) The clinic allowance
--
-- A runaway loop is what this exists to stop, so the test drives the limit down
-- rather than up: the cap has to bite, and it has to bite in a reported way.
-- ---------------------------------------------------------------------------
create temp table eligible_today as
select count(*)::int as n from public.get_reminder_targets(current_date);

-- Only the service role may move an allowance now (clinics_restrict_columns),
-- which is exactly how the billing side would do it.
set local role service_role;
update public.clinics set sms_daily_limit = 1;
reset role;

select is(
  (select count(*)::int from public.get_reminder_targets(current_date)),
  1,
  'The daily allowance caps how many reminders are handed to the sender'
);

select is(
  (select withheld from public.sms_quota_report(current_date)
   where clinic_id = 'c1111111-1111-1111-1111-111111111111'),
  (select n - 1 from eligible_today),
  'The quota report says exactly how many reminders were withheld'
);

-- Zero means zero, not "unlimited".
set local role service_role;
update public.clinics set sms_daily_limit = 0;
reset role;

select is(
  (select count(*)::int from public.get_reminder_targets(current_date)),
  0,
  'An allowance of zero sends nothing'
);

-- A skipped message never reached the provider, so it cannot have cost
-- anything and must not consume the allowance.
set local role service_role;
update public.clinics set sms_daily_limit = 100;
reset role;

insert into public.sms_logs (clinic_id, phone_masked, message, status, provider)
values ('c1111111-1111-1111-1111-111111111111', '0532 *** ** 99', 'test', 'skipped', 'dry-run');

select is(
  (select used_today from public.sms_usage('c1111111-1111-1111-1111-111111111111')),
  0,
  'A skipped reminder does not count against the allowance'
);

insert into public.sms_logs (clinic_id, phone_masked, message, status, provider)
values ('c1111111-1111-1111-1111-111111111111', '0532 *** ** 98', 'test', 'failed', 'netgsm');

select is(
  (select used_today from public.sms_usage('c1111111-1111-1111-1111-111111111111')),
  1,
  'A failed reminder does count: the provider was called and may have billed'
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
     from public.sms_logs
     where appointment_id is not null and status = 'sent'
     limit 1 $$,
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

-- ---------------------------------------------------------------------------
-- 6) The retry budget: one more go, then stop
--
-- A reminder that failed used to be dropped on the floor — the cron targets
-- tomorrow, so nothing looked at it again. It is now retried once, and after
-- that the problem is the account or the number, not the weather.
-- ---------------------------------------------------------------------------
reset role;

insert into public.appointments
  (id, clinic_id, patient_id, therapist_id, room_id, starts_at, ends_at)
values ('aaaa0000-0000-0000-0000-00000000bee5',
        'c1111111-1111-1111-1111-111111111111',
        '11110000-0000-0000-0000-000000000002',
        'b0000000-0000-0000-0000-000000000004',
        'e0000000-0000-0000-0000-000000000023',
        (current_date::timestamp + time '21:30') at time zone 'Europe/Istanbul',
        (current_date::timestamp + time '22:30') at time zone 'Europe/Istanbul');

select isnt_empty(
  $$ select 1 from public.get_reminder_targets(current_date)
     where appointment_id = 'aaaa0000-0000-0000-0000-00000000bee5' $$,
  'A fresh appointment is offered for its first attempt'
);

insert into public.sms_logs
  (clinic_id, appointment_id, phone_masked, message, status, kind, provider)
values ('c1111111-1111-1111-1111-111111111111',
        'aaaa0000-0000-0000-0000-00000000bee5',
        '0532 *** ** 02', 'x', 'failed', 'reminder', 'netgsm');

select isnt_empty(
  $$ select 1 from public.get_reminder_targets(current_date)
     where appointment_id = 'aaaa0000-0000-0000-0000-00000000bee5' $$,
  'After one failure the appointment is offered again — that is the retry'
);

insert into public.sms_logs
  (clinic_id, appointment_id, phone_masked, message, status, kind, provider)
values ('c1111111-1111-1111-1111-111111111111',
        'aaaa0000-0000-0000-0000-00000000bee5',
        '0532 *** ** 02', 'x', 'failed', 'reminder', 'netgsm');

select is_empty(
  $$ select 1 from public.get_reminder_targets(current_date)
     where appointment_id = 'aaaa0000-0000-0000-0000-00000000bee5' $$,
  'After two failures it is given up on rather than retried forever'
);

-- ---------------------------------------------------------------------------
-- 7) Failures reach the admin
-- ---------------------------------------------------------------------------
select cmp_ok(
  (select public.report_sms_failures(current_date)),
  '>',
  0,
  'Today''s failures produce a notification for the admin'
);

select is(
  (select public.report_sms_failures(current_date)),
  0,
  'Running it again does not notify the same admin twice'
);

select isnt_empty(
  $$ select 1 from public.notifications n
     join public.profiles p on p.id = n.recipient_id
     where n.type = 'sms_failed' and p.role = 'admin' $$,
  'The failure notification goes to an admin and nobody else'
);

-- ---------------------------------------------------------------------------
-- 8) Cancellations
--
-- Only for an appointment the patient was actually told about: a cancellation
-- must not be a clinic's first ever message to someone.
-- ---------------------------------------------------------------------------
update public.appointments set status = 'cancelled'
where id = 'aaaa0000-0000-0000-0000-00000000bee5';

select is_empty(
  $$ select 1 from public.get_cancellation_targets()
     where appointment_id = 'aaaa0000-0000-0000-0000-00000000bee5' $$,
  'An appointment whose reminder never went out gets no cancellation message'
);

-- Now give it a delivered reminder and cancel it.
insert into public.appointments
  (id, clinic_id, patient_id, therapist_id, room_id, starts_at, ends_at, status)
values ('aaaa0000-0000-0000-0000-00000000bee6',
        'c1111111-1111-1111-1111-111111111111',
        '11110000-0000-0000-0000-000000000003',
        'b0000000-0000-0000-0000-000000000004',
        'e0000000-0000-0000-0000-000000000023',
        (current_date::timestamp + interval '2 days' + time '10:00') at time zone 'Europe/Istanbul',
        (current_date::timestamp + interval '2 days' + time '11:00') at time zone 'Europe/Istanbul',
        'cancelled');

insert into public.sms_logs
  (clinic_id, appointment_id, phone_masked, message, status, kind, provider)
values ('c1111111-1111-1111-1111-111111111111',
        'aaaa0000-0000-0000-0000-00000000bee6',
        '0532 *** ** 03', 'hatırlatma', 'sent', 'reminder', 'netgsm');

select isnt_empty(
  $$ select 1 from public.get_cancellation_targets()
     where appointment_id = 'aaaa0000-0000-0000-0000-00000000bee6' $$,
  'An appointment cancelled after its reminder earns a cancellation message'
);

-- And once it has been told, it is not told again.
insert into public.sms_logs
  (clinic_id, appointment_id, phone_masked, message, status, kind, provider)
values ('c1111111-1111-1111-1111-111111111111',
        'aaaa0000-0000-0000-0000-00000000bee6',
        '0532 *** ** 03', 'iptal', 'sent', 'cancellation', 'netgsm');

select is_empty(
  $$ select 1 from public.get_cancellation_targets()
     where appointment_id = 'aaaa0000-0000-0000-0000-00000000bee6' $$,
  'A cancellation is sent once, not once per cron tick'
);

-- ---------------------------------------------------------------------------
-- 9) Delivery reports
--
-- "The provider accepted it" and "the handset got it" are different facts, and
-- only the first one is known at send time. They live in different columns so
-- that learning the second cannot disturb the first — `status = 'sent'` is what
-- stops an appointment being texted twice.
-- ---------------------------------------------------------------------------
reset role;

insert into public.sms_logs
  (clinic_id, phone_masked, message, status, kind, provider, provider_message_id, sent_at)
values ('c1111111-1111-1111-1111-111111111111', '0532 *** ** 77', 'x', 'sent',
        'reminder', 'netgsm', '9988776655', now() - interval '1 hour');

set local role service_role;

select isnt_empty(
  $$ select 1 from public.pending_delivery_reports(50)
     where provider_message_id = '9988776655' $$,
  'An accepted message with an id is queued for a delivery report'
);

-- Asked too soon, every answer is "waiting"; the grace period keeps the API
-- call for when it can say something.
reset role;
update public.sms_logs set sent_at = now() where provider_message_id = '9988776655';
set local role service_role;

select is_empty(
  $$ select 1 from public.pending_delivery_reports(50)
     where provider_message_id = '9988776655' $$,
  'A message sent seconds ago is not asked about yet'
);

reset role;
update public.sms_logs set sent_at = now() - interval '1 hour'
where provider_message_id = '9988776655';
set local role service_role;

select lives_ok(
  $$ select public.apply_delivery_report(
       (select id from public.sms_logs where provider_message_id = '9988776655'),
       'undelivered', '3', 'Hatalı veya kısıtlı numara') $$,
  'A delivery report can be recorded'
);

select is(
  (select status from public.sms_logs where provider_message_id = '9988776655'),
  'sent',
  'Recording what the network said does not rewrite what we did'
);

select is(
  (select delivery_status from public.sms_logs where provider_message_id = '9988776655'),
  'undelivered',
  'An undelivered message is visible as undelivered'
);

select is_empty(
  $$ select 1 from public.pending_delivery_reports(50)
     where provider_message_id = '9988776655' $$,
  'A message with a final report is not asked about again'
);

-- ---------------------------------------------------------------------------
-- 10) The clinic's own SMS account (Model B)
--
-- The password is the whole point. It belongs to the clinic, and this
-- application has no business being able to show it to anybody — including the
-- admin who typed it.
-- ---------------------------------------------------------------------------
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-0000-0000-000000000001","role":"authenticated"}';

select lives_ok(
  $$ select public.set_clinic_sms_credentials('netgsm', 'klinik_api', 'CokGizli123', 'DENGE') $$,
  'An admin can store the clinic''s own SMS account'
);

select is(
  (select username from public.clinic_sms_status()),
  'klinik_api',
  'The admin can see which account is configured'
);

-- The table itself is readable by nobody: a SELECT would hand out the username
-- and the secret id for no good reason.
select throws_ok(
  $$ select 1 from public.clinic_sms_settings $$,
  '42501',
  null,
  'Not even an admin reads the credentials table directly'
);

-- And the one function that decrypts is the sender's alone.
select throws_ok(
  $$ select public.clinic_sms_config('c1111111-1111-1111-1111-111111111111') $$,
  '42501',
  null,
  'The app cannot decrypt the clinic''s SMS password'
);

-- A therapist cannot set the clinic's billing account.
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-0000-0000-000000000002","role":"authenticated"}';

select throws_ok(
  $$ select public.set_clinic_sms_credentials('netgsm', 'sahte', 'sahte', 'SAHTE') $$,
  '42501',
  null,
  'A therapist cannot point the clinic''s SMS at another account'
);

-- The sender, and only the sender, gets the password back.
reset role;
set local role service_role;

select is(
  (select password from public.clinic_sms_config('c1111111-1111-1111-1111-111111111111')),
  'CokGizli123',
  'The sender can decrypt the clinic''s password'
);

-- ---------------------------------------------------------------------------
-- 11) Rotating and deleting the account (findings B11 and B9)
--
-- Both of these paths were broken, and neither had a test, which is how they
-- stayed broken. B9 in particular had never run to completion even once.
-- ---------------------------------------------------------------------------
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-0000-0000-000000000001","role":"authenticated"}';

-- B11: a second save has to take the update branch. Before the per-clinic lock
-- in 20261106100000, two devices saving for the FIRST time could both find no
-- secret and both call vault.create_secret, and the loser saw a raw
-- `duplicate key value violates unique constraint "secrets_name_idx"`. The
-- single-session case asserted here is the half a test can reach; the race
-- itself is in supabase/tests/concurrency/.
select lives_ok(
  $$ select public.set_clinic_sms_credentials('netgsm', 'klinik_api', 'YeniSifre456', 'DENGE') $$,
  'Saving the account again rotates the password instead of failing'
);

reset role;
set local role service_role;

select is(
  (select password from public.clinic_sms_config('c1111111-1111-1111-1111-111111111111')),
  'YeniSifre456',
  'Rotating replaces the stored password'
);

select is(
  (select count(*)::int from vault.secrets
   where name = 'clinic_sms_password:c1111111-1111-1111-1111-111111111111'),
  1,
  'Rotating leaves one Vault entry, so an old password cannot linger'
);

-- B9: the delete path. Until 20261106100000 this raised
-- `42702 column reference "secret" is ambiguous`, because the function's own
-- `secret` variable collided with vault.secrets.secret. It went unseen for two
-- reasons: no test called the function, and PL/pgSQL only parses a statement
-- when it first executes — the broken line sits inside `if secret is not null`,
-- so a clinic with no stored password ran the function happily. That is why
-- this test stores a password first.
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-0000-0000-000000000001","role":"authenticated"}';

select lives_ok(
  $$ select public.clear_clinic_sms_credentials() $$,
  'An admin can delete the clinic''s SMS account'
);

select is(
  (select configured from public.clinic_sms_status()),
  false,
  'The account reads as unconfigured once deleted'
);

reset role;
set local role service_role;

select is(
  (select count(*)::int from vault.secrets
   where name = 'clinic_sms_password:c1111111-1111-1111-1111-111111111111'),
  0,
  'Deleting the account also removes the password from Vault'
);

select * from finish();

rollback;
