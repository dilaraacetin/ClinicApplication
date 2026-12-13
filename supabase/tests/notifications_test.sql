-- ===========================================================================
-- Notifications (pgTAP)
--
-- A push leaves Türkiye, so no push may ever carry a patient's name. Section 1
-- checks this against the whole catalogue rather than trusting a convention.
-- ===========================================================================

begin;

create extension if not exists pgtap with schema extensions;

select plan(28);

-- ---------------------------------------------------------------------------
-- 1) Nothing personal can reach a push
-- ---------------------------------------------------------------------------

-- Every type has fixed push text, so the sender never composes one.
select is_empty(
  $$ select type from public.notification_types
     where push_body is null or btrim(push_body) = '' or btrim(push_title) = '' $$,
  'Every notification type carries its own fixed push text'
);

-- A placeholder would make the push text a template filled with data.
select is_empty(
  $$ select type from public.notification_types
     where push_body like '%\%%' or push_body like '%{%' or push_body like '%$%' $$,
  'No push sentence is a template waiting to be filled with data'
);

select is_empty(
  $$ select t.type from public.notification_types t
     join public.patients p on t.push_body ilike '%' || p.full_name || '%'
                            or t.push_title ilike '%' || p.full_name || '%' $$,
  'No patient name appears anywhere in the push catalogue'
);

-- The sender's queue exposes the generic text and identifiers, not the
-- detailed title and body.
select bag_eq(
  $$ select parameter_name::text
     from information_schema.parameters
     where specific_schema = 'public'
       and specific_name like 'pending\_push\_notifications%'
       and parameter_mode = 'OUT' $$,
  $$ values ('id'), ('recipient_id'), ('type'), ('deep_link'),
            ('push_title'), ('push_body'), ('tokens') $$,
  'The push queue exposes no column that could carry a patient name'
);

select isnt_empty(
  $$ select 1 from public.notifications n
     join public.notification_types t on t.type = n.type
     where n.body <> t.push_body $$,
  'The notification centre holds detail the push does not'
);

-- ---------------------------------------------------------------------------
-- 2) Triggers produce the catalogue's notifications
-- ---------------------------------------------------------------------------
create temp table before as
select
  (select count(*) from public.notifications
   where recipient_id = 'b0000000-0000-0000-0000-000000000002') as emre,
  (select count(*) from public.notifications
   where recipient_id = 'b0000000-0000-0000-0000-000000000001') as admin;

insert into public.appointments
  (clinic_id, patient_id, therapist_id, room_id, starts_at, ends_at, created_by)
values ('c1111111-1111-1111-1111-111111111111',
        '11110000-0000-0000-0000-000000000001',
        'b0000000-0000-0000-0000-000000000002',
        'e0000000-0000-0000-0000-000000000021',
        now() + interval '10 days',
        now() + interval '10 days 1 hour',
        'b0000000-0000-0000-0000-000000000006');

select is(
  (select count(*)::int from public.notifications
   where recipient_id = 'b0000000-0000-0000-0000-000000000002'
     and type = 'appointment_assigned'
     and created_at > now() - interval '5 seconds'),
  1,
  'A therapist is told when a receptionist books them a session'
);

-- The in-app body may name the patient; the push may not.
select isnt_empty(
  $$ select 1 from public.notifications
     where type = 'appointment_assigned'
       and recipient_id = 'b0000000-0000-0000-0000-000000000002'
       and body like '%Ayşe Yılmaz%' $$,
  'The in-app notification names the patient'
);

insert into public.appointments
  (clinic_id, patient_id, therapist_id, room_id, starts_at, ends_at, created_by)
values ('c1111111-1111-1111-1111-111111111111',
        '11110000-0000-0000-0000-000000000002',
        'b0000000-0000-0000-0000-000000000003',
        'e0000000-0000-0000-0000-000000000022',
        now() + interval '11 days',
        now() + interval '11 days 1 hour',
        'b0000000-0000-0000-0000-000000000003');

select is_empty(
  $$ select 1 from public.notifications
     where recipient_id = 'b0000000-0000-0000-0000-000000000003'
       and type = 'appointment_assigned'
       and created_at > now() - interval '5 seconds' $$,
  'A therapist who books their own session is not notified about it'
);

update public.appointments
set starts_at = starts_at + interval '1 hour', ends_at = ends_at + interval '1 hour'
where therapist_id = 'b0000000-0000-0000-0000-000000000002'
  and starts_at > now() + interval '9 days';

select isnt_empty(
  $$ select 1 from public.notifications
     where recipient_id = 'b0000000-0000-0000-0000-000000000002'
       and type = 'appointment_changed' $$,
  'Moving an appointment tells its therapist'
);

update public.appointments
set status = 'cancelled', cancelled_reason = 'Hasta bildirdi'
where therapist_id = 'b0000000-0000-0000-0000-000000000002'
  and starts_at > now() + interval '9 days';

select isnt_empty(
  $$ select 1 from public.notifications
     where recipient_id = 'b0000000-0000-0000-0000-000000000001'
       and type = 'appointment_cancelled' $$,
  'Cancelling an appointment tells the admin'
);

insert into public.overtime_records (clinic_id, therapist_id, work_date, minutes)
values ('c1111111-1111-1111-1111-111111111111',
        'b0000000-0000-0000-0000-000000000002', current_date, 90);

select isnt_empty(
  $$ select 1 from public.notifications
     where recipient_id = 'b0000000-0000-0000-0000-000000000001'
       and type = 'overtime_pending' $$,
  'A new overtime record asks the admin to approve it'
);

-- Approve as an admin: the approval guard refuses a caller with no profile.
set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-0000-0000-000000000001","role":"authenticated"}';

update public.overtime_records set status = 'approved'
where therapist_id = 'b0000000-0000-0000-0000-000000000002' and minutes = 90;

reset role;

select isnt_empty(
  $$ select 1 from public.notifications
     where recipient_id = 'b0000000-0000-0000-0000-000000000002'
       and type = 'overtime_approved' $$,
  'Resolving an overtime record tells the therapist'
);

-- ---------------------------------------------------------------------------
-- 3) Preferences: off means nothing is produced at all
-- ---------------------------------------------------------------------------
insert into public.notification_preferences (profile_id, type, enabled)
values ('b0000000-0000-0000-0000-000000000004', 'appointment_assigned', false);

insert into public.appointments
  (clinic_id, patient_id, therapist_id, room_id, starts_at, ends_at, created_by)
values ('c1111111-1111-1111-1111-111111111111',
        '11110000-0000-0000-0000-000000000004',
        'b0000000-0000-0000-0000-000000000004',
        'e0000000-0000-0000-0000-000000000023',
        now() + interval '12 days',
        now() + interval '12 days 1 hour',
        'b0000000-0000-0000-0000-000000000006');

select is_empty(
  $$ select 1 from public.notifications
     where recipient_id = 'b0000000-0000-0000-0000-000000000004'
       and type = 'appointment_assigned'
       and created_at > now() - interval '5 seconds' $$,
  'A type switched off produces no notification, and so no push either'
);

-- ---------------------------------------------------------------------------
-- 4) The note reminder
-- ---------------------------------------------------------------------------
set local role service_role;

-- The seed has sessions without notes, so the first run has work to do.
select cmp_ok(
  (select public.generate_note_reminders()),
  '>',
  0,
  'Sessions past their two hours without a note are chased'
);

-- A second run must find nothing, or the therapist is nagged every tick.
select is(
  (select public.generate_note_reminders()),
  0,
  'A second run produces no duplicate note reminders'
);

select is_empty(
  $$ select 1 from public.notifications n
     join public.session_notes s
       on n.deep_link = '/session-note/' || s.appointment_id::text
     where n.type = 'note_missing' $$,
  'No reminder is sent for a session that already has a note'
);

-- The morning summary is once a day, not once a tick.
select cmp_ok(
  (select public.generate_daily_agenda()),
  '>',
  0,
  'The morning agenda reaches the therapists working today'
);

select is(
  (select public.generate_daily_agenda()),
  0,
  'Running the morning agenda again produces nothing'
);

reset role;

-- ---------------------------------------------------------------------------
-- 5) Only the recipient reads their own notifications
-- ---------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-0000-0000-000000000002","role":"authenticated"}';

select isnt_empty(
  $$ select 1 from public.notifications $$,
  'A therapist sees their own notifications'
);

select is_empty(
  $$ select 1 from public.notifications
     where recipient_id <> 'b0000000-0000-0000-0000-000000000002' $$,
  'A therapist sees nobody else''s notifications — not even the admin''s'
);

select throws_ok(
  $$ insert into public.notifications (clinic_id, recipient_id, type, title, body)
     values ('c1111111-1111-1111-1111-111111111111',
             'b0000000-0000-0000-0000-000000000002',
             'appointment_assigned', 'Sahte', 'Sahte') $$,
  '42501',
  null,
  'Nobody can write themselves a notification'
);

-- Marking read is allowed; rewriting the record is not.
select lives_ok(
  $$ update public.notifications set read_at = now()
     where recipient_id = 'b0000000-0000-0000-0000-000000000002' $$,
  'A recipient can mark their notifications read'
);

select throws_ok(
  $$ update public.notifications set body = 'Başka bir şey'
     where recipient_id = 'b0000000-0000-0000-0000-000000000002' $$,
  '42501',
  'Bildirimde yalnızca okundu bilgisi değiştirilebilir. Reddedilen: body',
  'A recipient cannot rewrite what a notification says'
);

-- The guard allowlists what may change, so new columns are refused by default.
-- An editable `pushed_at` or `claimed_at` would let a recipient suppress their
-- own push.
select throws_ok(
  $$ update public.notifications set pushed_at = now()
     where recipient_id = 'b0000000-0000-0000-0000-000000000002' $$,
  '42501',
  'Bildirimde yalnızca okundu bilgisi değiştirilebilir. Reddedilen: pushed_at',
  'A recipient cannot suppress their own push by marking it sent'
);

select throws_ok(
  $$ update public.notifications set claimed_at = now()
     where recipient_id = 'b0000000-0000-0000-0000-000000000002' $$,
  '42501',
  'Bildirimde yalnızca okundu bilgisi değiştirilebilir. Reddedilen: claimed_at',
  'Nor by claiming it for a sender that will never run'
);

-- ---------------------------------------------------------------------------
-- 6) Device tokens belong to the device they were issued on
-- ---------------------------------------------------------------------------
select lives_ok(
  $$ insert into public.device_tokens (user_id, expo_push_token, platform)
     values ('a0000000-0000-0000-0000-000000000002', 'ExponentPushToken[emre]', 'ios') $$,
  'A user can register their own device'
);

select throws_ok(
  $$ insert into public.device_tokens (user_id, expo_push_token, platform)
     values ('a0000000-0000-0000-0000-000000000003', 'ExponentPushToken[baska]', 'ios') $$,
  '42501',
  null,
  'A user cannot register a device against somebody else''s account'
);

reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-0000-0000-000000000003","role":"authenticated"}';

select is_empty(
  $$ select 1 from public.device_tokens $$,
  'Another user cannot see that device token'
);

select * from finish();

rollback;
