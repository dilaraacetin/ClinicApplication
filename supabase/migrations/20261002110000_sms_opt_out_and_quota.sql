-- Two limits on reminders, enforced in the eligibility query so the sender
-- cannot bypass them:
-- 1. SMS opt-out. A reminder is a service message and needs no prior consent,
--    but a patient who objects is not texted.
-- 2. Daily and monthly allowance per clinic: a circuit breaker against a
--    sending loop, not a budget.

alter table public.patients
  add column sms_opt_out boolean not null default false;

comment on column public.patients.sms_opt_out is
  'The patient asked not to receive SMS. Reminders skip them; this is not consent withdrawal for anything else.';

alter table public.clinics
  -- About five times a full day's reminders; a clinic that needs more raises it.
  add column sms_daily_limit int not null default 100 check (sms_daily_limit >= 0),
  add column sms_monthly_limit int not null default 2000 check (sms_monthly_limit >= 0);

-- ---------------------------------------------------------------------------
-- Eligibility, shared by get_reminder_targets and sms_quota_report so the
-- rules exist once. Granted to nobody: the two callers are security definer
-- functions owned by the same role; clients cannot call it.
-- ---------------------------------------------------------------------------
create or replace function public.reminder_candidates(p_date date)
returns table (
  appointment_id uuid,
  clinic_id uuid,
  clinic_name text,
  clinic_timezone text,
  patient_id uuid,
  patient_name text,
  phone text,
  phone_masked text,
  starts_at timestamptz,
  local_time text,
  -- Position in the clinic's queue for the day; the quota keeps the earliest.
  queue_position bigint
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    a.id,
    c.id,
    c.name,
    c.timezone,
    p.id,
    p.full_name,
    p.phone,
    public.mask_phone(p.phone),
    a.starts_at,
    to_char(a.starts_at at time zone c.timezone, 'HH24:MI'),
    row_number() over (partition by a.clinic_id order by a.starts_at, a.id)
  from public.appointments a
  join public.clinics c on c.id = a.clinic_id
  join public.patients p on p.id = a.patient_id
  where a.status = 'planned'
    and a.starts_at >= (p_date::timestamp at time zone c.timezone)
    and a.starts_at < ((p_date + 1)::timestamp at time zone c.timezone)
    -- The patient asked not to be texted.
    and not p.sms_opt_out
    -- No number, no reminder.
    and p.phone is not null
    and length(regexp_replace(p.phone, '\D', '', 'g')) >= 10
    -- Never text the same appointment twice.
    and not exists (
      select 1 from public.sms_logs s
      where s.appointment_id = a.id and s.status = 'sent'
    );
$$;

revoke execute on function public.reminder_candidates(date)
  from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Usage so far. `sent` and `failed` both reached the provider and may have
-- been billed; `skipped` did not and is not counted.
-- ---------------------------------------------------------------------------
create or replace function public.sms_usage(p_clinic uuid)
returns table (used_today int, used_month int, daily_limit int, monthly_limit int)
language sql
stable
security definer
set search_path = ''
as $$
  select
    (select count(*)::int from public.sms_logs s
     where s.clinic_id = c.id and s.status in ('sent', 'failed')
       and s.sent_at >= (date_trunc('day', now() at time zone c.timezone) at time zone c.timezone)),
    (select count(*)::int from public.sms_logs s
     where s.clinic_id = c.id and s.status in ('sent', 'failed')
       and s.sent_at >= (date_trunc('month', now() at time zone c.timezone) at time zone c.timezone)),
    c.sms_daily_limit,
    c.sms_monthly_limit
  from public.clinics c
  where c.id = p_clinic;
$$;

grant execute on function public.sms_usage(uuid) to service_role;

-- ---------------------------------------------------------------------------
-- The sendable set. Rows past the allowance are omitted rather than flagged:
-- a buggy sender can ignore a flag, but not a shorter list.
-- ---------------------------------------------------------------------------
drop function if exists public.get_reminder_targets(date);

create function public.get_reminder_targets(p_date date)
returns table (
  appointment_id uuid,
  clinic_id uuid,
  clinic_name text,
  clinic_timezone text,
  patient_id uuid,
  patient_name text,
  phone text,
  phone_masked text,
  starts_at timestamptz,
  local_time text
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    r.appointment_id, r.clinic_id, r.clinic_name, r.clinic_timezone,
    r.patient_id, r.patient_name, r.phone, r.phone_masked,
    r.starts_at, r.local_time
  from public.reminder_candidates(p_date) r
  cross join lateral public.sms_usage(r.clinic_id) u
  where r.queue_position <= greatest(
    least(u.daily_limit - u.used_today, u.monthly_limit - u.used_month), 0)
  order by r.starts_at;
$$;

revoke execute on function public.get_reminder_targets(date) from public, anon, authenticated;
grant execute on function public.get_reminder_targets(date) to service_role;

comment on function public.get_reminder_targets(date) is
  'Returns only the fields an SMS reminder may contain: patient name, phone, time, clinic name and the clinic timezone the quiet-hours guard needs. Diagnosis, notes and therapist are deliberately absent. Opted-out patients and anything past the clinic allowance are already excluded.';

-- ---------------------------------------------------------------------------
-- What the quota withheld. The cron targets tomorrow, so a withheld reminder
-- is lost, not retried; the sender reports these numbers to make that visible.
-- ---------------------------------------------------------------------------
create or replace function public.sms_quota_report(p_date date)
returns table (
  clinic_id uuid,
  clinic_name text,
  eligible int,
  allowed int,
  withheld int,
  used_today int,
  daily_limit int,
  used_month int,
  monthly_limit int
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    r.clinic_id,
    r.clinic_name,
    count(*)::int,
    count(*) filter (
      where r.queue_position <= greatest(
        least(u.daily_limit - u.used_today, u.monthly_limit - u.used_month), 0))::int,
    count(*) filter (
      where r.queue_position > greatest(
        least(u.daily_limit - u.used_today, u.monthly_limit - u.used_month), 0))::int,
    min(u.used_today)::int,
    min(u.daily_limit)::int,
    min(u.used_month)::int,
    min(u.monthly_limit)::int
  from public.reminder_candidates(p_date) r
  cross join lateral public.sms_usage(r.clinic_id) u
  group by r.clinic_id, r.clinic_name;
$$;

revoke execute on function public.sms_quota_report(date) from public, anon, authenticated;
grant execute on function public.sms_quota_report(date) to service_role;
