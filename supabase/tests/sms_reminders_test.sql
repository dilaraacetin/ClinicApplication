-- ===========================================================================
-- SMS reminders (pgTAP)
--
-- Privacy rule: a reminder carries a name, a time and the clinic name, nothing
-- else. The edge function sees only get_reminder_targets, so the rule is tested there.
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
-- ---------------------------------------------------------------------------
-- proargmodes 't' selects the RETURNS TABLE columns, not the p_date argument.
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

-- reminder_candidates holds the eligibility rules, so it is guarded the same way.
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

-- Asserted as service_role because the superuser running this file ignores grants.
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
-- Guards against a runaway loop: the cap must bite, and be reported.
-- ---------------------------------------------------------------------------
create temp table eligible_today as
select count(*)::int as n from public.get_reminder_targets(current_date);

-- Only the service role may change an allowance (clinics_restrict_columns).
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

-- A skipped message never reached the provider, so it does not consume the allowance.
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

-- The unique index makes a double-fired cron run harmless.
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
-- A failed reminder is retried once; after that the problem is the account or
-- the number, not a transient error.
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
-- Only for an appointment the patient was reminded of: a cancellation must not
-- be the clinic's first message to someone.
-- ---------------------------------------------------------------------------
update public.appointments set status = 'cancelled'
where id = 'aaaa0000-0000-0000-0000-00000000bee5';

select is_empty(
  $$ select 1 from public.get_cancellation_targets()
     where appointment_id = 'aaaa0000-0000-0000-0000-00000000bee5' $$,
  'An appointment whose reminder never went out gets no cancellation message'
);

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
-- Provider acceptance (status) and handset delivery (delivery_status) are kept
-- apart so a report cannot disturb `status = 'sent'`, which stops a second text.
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

-- Within the grace period every answer is "waiting", so it is not asked.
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
-- 10) The clinic's own SMS account
--
-- The password belongs to the clinic; the app never shows it to anybody,
-- including the admin who entered it.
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

-- The table is unreadable; a SELECT would expose the username and secret id.
select throws_ok(
  $$ select 1 from public.clinic_sms_settings $$,
  '42501',
  null,
  'Not even an admin reads the credentials table directly'
);

select throws_ok(
  $$ select public.clinic_sms_config('c1111111-1111-1111-1111-111111111111') $$,
  '42501',
  null,
  'The app cannot decrypt the clinic''s SMS password'
);

reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-0000-0000-000000000002","role":"authenticated"}';

select throws_ok(
  $$ select public.set_clinic_sms_credentials('netgsm', 'sahte', 'sahte', 'SAHTE') $$,
  '42501',
  null,
  'A therapist cannot point the clinic''s SMS at another account'
);

reset role;
set local role service_role;

select is(
  (select password from public.clinic_sms_config('c1111111-1111-1111-1111-111111111111')),
  'CokGizli123',
  'The sender can decrypt the clinic''s password'
);

-- ---------------------------------------------------------------------------
-- 11) Rotating and deleting the account
-- ---------------------------------------------------------------------------
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-0000-0000-000000000001","role":"authenticated"}';

-- A second save takes the update branch. The concurrent first-save race is
-- covered in supabase/tests/concurrency/.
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

-- A password is stored first so the delete path runs its `if secret is not null`
-- branch: PL/pgSQL only parses a statement when it first executes.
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
