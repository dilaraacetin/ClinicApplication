-- ===========================================================================
-- Team, overtime and admin settings (pgTAP)
--
-- Run with:  supabase test db
--
-- Covers the phase 3 surface: the weekly figures behind the therapist chart,
-- the overtime approval path, and the admin-only writes behind the settings
-- screens.
-- ===========================================================================

begin;

create extension if not exists pgtap with schema extensions;

select plan(22);

-- ---------------------------------------------------------------------------
-- 1) get_therapist_week — one row per weekday, aligned to the work schedule
-- ---------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-0000-0000-000000000001","role":"authenticated"}';

select is(
  (select count(*)::int from public.get_therapist_week(
     'b0000000-0000-0000-0000-000000000002', date_trunc('week', current_date)::date)),
  7,
  'get_therapist_week returns all seven days of the week'
);

-- Emre Kaya works Mon-Fri 09:00-18:00, so a Monday plans 540 minutes.
select is(
  (select planned_minutes from public.get_therapist_week(
     'b0000000-0000-0000-0000-000000000002', date_trunc('week', current_date)::date)
   where extract(dow from day)::int = 1),
  540,
  'Planned minutes come from the work schedule (Monday 09:00-18:00)'
);

select is(
  (select planned_minutes from public.get_therapist_week(
     'b0000000-0000-0000-0000-000000000002', date_trunc('week', current_date)::date)
   where extract(dow from day)::int = 0),
  0,
  'A weekday without a schedule plans no minutes'
);

-- Ayşe Tan is part time (Tue and Thu only), so her week plans less than a
-- full-time therapist's.
select cmp_ok(
  (select sum(planned_minutes)::int from public.get_therapist_week(
     'b0000000-0000-0000-0000-000000000005', date_trunc('week', current_date)::date)),
  '<',
  (select sum(planned_minutes)::int from public.get_therapist_week(
     'b0000000-0000-0000-0000-000000000002', date_trunc('week', current_date)::date)),
  'A part-time therapist plans fewer weekly minutes than a full-time one'
);

-- ---------------------------------------------------------------------------
-- 2) get_team_overview — the team list's single call
-- ---------------------------------------------------------------------------
select is(
  (select count(*)::int from public.get_team_overview(current_date)),
  4,
  'get_team_overview lists the four therapists, not the admin or receptionist'
);

select isnt_empty(
  $$ select 1 from public.get_team_overview(current_date)
     where pending_overtime_minutes > 0 $$,
  'Pending overtime shows up in the team overview'
);

-- ---------------------------------------------------------------------------
-- 3) Overtime approval
-- ---------------------------------------------------------------------------

-- An admin approving stamps the approver and the timestamp via the trigger.
select lives_ok(
  $$ select public.approve_overtime(
       (select id from public.overtime_records where status = 'pending'
        order by work_date limit 1),
       true) $$,
  'An admin can approve a pending overtime record'
);

select is(
  (select count(*)::int from public.overtime_records
   where status = 'approved'
     and approved_by = 'b0000000-0000-0000-0000-000000000001'
     and approved_at is not null),
  1,
  'Approval stamps who approved it and when'
);

-- Approving the same record twice is refused rather than silently repeated.
select throws_ok(
  $$ select public.approve_overtime(
       (select id from public.overtime_records where status = 'approved' limit 1),
       true) $$,
  '23514',
  null,
  'An already-resolved overtime record cannot be approved again'
);

-- ---------------------------------------------------------------------------
-- 4) A therapist cannot approve — and now hears about it
--
-- RLS filters rows instead of raising, so the RPC used to return success while
-- changing nothing. It now reports the refusal.
-- ---------------------------------------------------------------------------
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-0000-0000-000000000002","role":"authenticated"}';

select throws_ok(
  $$ select public.approve_overtime(
       (select id from public.overtime_records where status = 'pending' limit 1),
       true) $$,
  '23514',
  null,
  'A therapist approving overtime is refused with an error, not a silent no-op'
);

-- ---------------------------------------------------------------------------
-- 5) Admin-only settings writes
-- ---------------------------------------------------------------------------
select throws_ok(
  $$ insert into public.floors (clinic_id, name, sort_order)
     values ('c1111111-1111-1111-1111-111111111111', 'Kaçak kat', 9) $$,
  '42501',
  null,
  'A therapist cannot add a floor'
);

select throws_ok(
  $$ insert into public.rooms (clinic_id, floor_id, name, sort_order)
     values ('c1111111-1111-1111-1111-111111111111',
             'd0000000-0000-0000-0000-000000000001', 'Kaçak salon', 9) $$,
  '42501',
  null,
  'A therapist cannot add a room'
);

select throws_ok(
  $$ insert into public.work_schedules (clinic_id, therapist_id, weekday, starts_at, ends_at)
     values ('c1111111-1111-1111-1111-111111111111',
             'b0000000-0000-0000-0000-000000000002', 0, '08:00', '20:00') $$,
  '42501',
  null,
  'A therapist cannot write their own work schedule'
);

select throws_ok(
  $$ insert into public.package_definitions (clinic_id, name, session_count, price)
     values ('c1111111-1111-1111-1111-111111111111', 'Kaçak paket', 5, 1000) $$,
  '42501',
  null,
  'A therapist cannot define a package'
);

-- A therapist may now edit their own profile (their name), so this write is no
-- longer filtered away by RLS — profiles_restrict_self_update refuses it out
-- loud instead. The role still does not move, which is the point.
select throws_ok(
  $$ update public.profiles set role = 'admin'
     where id = 'b0000000-0000-0000-0000-000000000002' $$,
  '42501',
  null,
  'A therapist cannot promote themselves to admin'
);

-- ---------------------------------------------------------------------------
-- 6) The admin can do all of it
-- ---------------------------------------------------------------------------
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-0000-0000-000000000001","role":"authenticated"}';

select lives_ok(
  $$ insert into public.package_definitions (clinic_id, name, session_count, price)
     values ('c1111111-1111-1111-1111-111111111111', '5 Seans Deneme', 5, 6000) $$,
  'An admin can define a package'
);

-- ---------------------------------------------------------------------------
-- 7) The clinic row: what an admin may change about their own clinic
--
-- RLS grants UPDATE on the row but cannot restrict columns, so without the
-- trigger an admin could rewrite `sms_daily_limit` — the one number standing
-- between a loop and a four-figure invoice, and a future subscription
-- allowance besides.
-- ---------------------------------------------------------------------------
create temp table clinic_audit_before as
select count(*)::int as n from public.audit_logs where entity = 'clinics';

select lives_ok(
  $$ update public.clinics set name = 'Denge Fizyoterapi ve Reformer'
     where id = 'c1111111-1111-1111-1111-111111111111' $$,
  'An admin can rename their own clinic'
);

select lives_ok(
  $$ update public.clinics
     set address = 'Moda Cad. No 14, Kadıköy', phone = '0216 330 14 41', timezone = 'Europe/Istanbul'
     where id = 'c1111111-1111-1111-1111-111111111111' $$,
  'An admin can correct the clinic''s address, phone and timezone'
);

select throws_ok(
  $$ update public.clinics set sms_daily_limit = 99999
     where id = 'c1111111-1111-1111-1111-111111111111' $$,
  '42501',
  null,
  'An admin cannot raise their own SMS allowance'
);

select throws_ok(
  $$ update public.clinics set sms_monthly_limit = 99999
     where id = 'c1111111-1111-1111-1111-111111111111' $$,
  '42501',
  null,
  'An admin cannot raise their own monthly SMS allowance'
);

select is(
  (select sms_daily_limit from public.clinics
   where id = 'c1111111-1111-1111-1111-111111111111'),
  100,
  'The allowance is still what it was'
);

-- Every one of those changes is on the record, including which fields moved.
select isnt_empty(
  $$ select 1 from public.audit_logs
     where entity = 'clinics' and action = 'update'
       and meta -> 'changed_fields' ? 'name' $$,
  'Renaming the clinic lands in the audit log'
);

select * from finish();

rollback;
