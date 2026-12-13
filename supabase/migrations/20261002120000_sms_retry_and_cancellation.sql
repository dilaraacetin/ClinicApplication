-- 1. A failed reminder is retried once, then the clinic is notified.
-- 2. An appointment cancelled after its reminder went out gets a short
--    cancellation SMS, so the patient does not travel for nothing.

-- ---------------------------------------------------------------------------
-- Which kind of message a log row is
-- ---------------------------------------------------------------------------
alter table public.sms_logs
  add column kind text not null default 'reminder'
    check (kind in ('reminder', 'cancellation'));

-- One sent message per appointment and kind: a reminded-then-cancelled
-- appointment legitimately gets two.
drop index public.sms_logs_one_per_appointment;

create unique index sms_logs_one_per_appointment
  on public.sms_logs (appointment_id, kind)
  where appointment_id is not null and status = 'sent';

-- ---------------------------------------------------------------------------
-- Eligibility with a retry budget: the first send plus one retry. After two
-- failures the cause is the account or the number, not a transient error.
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
    and not p.sms_opt_out
    and p.phone is not null
    and length(regexp_replace(p.phone, '\D', '', 'g')) >= 10
    and not exists (
      select 1 from public.sms_logs s
      where s.appointment_id = a.id and s.kind = 'reminder' and s.status = 'sent'
    )
    -- The first attempt plus one retry.
    and (
      select count(*) from public.sms_logs s
      where s.appointment_id = a.id and s.kind = 'reminder' and s.status = 'failed'
    ) < 2;
$$;

revoke execute on function public.reminder_candidates(date)
  from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Cancellations: only for appointments whose reminder was sent. A patient
-- never told about the appointment does not need to hear it is off.
-- The message carries no name (see buildCancellation in _shared/sms.ts).
-- ---------------------------------------------------------------------------
create or replace function public.cancellation_candidates(p_within interval default '7 days')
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
    to_char(a.starts_at at time zone c.timezone, 'DD.MM.YYYY HH24:MI'),
    row_number() over (partition by a.clinic_id order by a.updated_at, a.id)
  from public.appointments a
  join public.clinics c on c.id = a.clinic_id
  join public.patients p on p.id = a.patient_id
  where a.status = 'cancelled'
    -- A no-show is not a cancellation and gets no message.
    and a.updated_at > now() - p_within
    -- Past appointments are not worth a cancellation message.
    and a.starts_at > now()
    and not p.sms_opt_out
    and p.phone is not null
    and length(regexp_replace(p.phone, '\D', '', 'g')) >= 10
    -- The reminder was sent…
    and exists (
      select 1 from public.sms_logs s
      where s.appointment_id = a.id and s.kind = 'reminder' and s.status = 'sent'
    )
    -- …and no cancellation has been sent yet.
    and not exists (
      select 1 from public.sms_logs s
      where s.appointment_id = a.id and s.kind = 'cancellation' and s.status = 'sent'
    )
    and (
      select count(*) from public.sms_logs s
      where s.appointment_id = a.id and s.kind = 'cancellation' and s.status = 'failed'
    ) < 2;
$$;

revoke execute on function public.cancellation_candidates(interval)
  from public, anon, authenticated, service_role;

create or replace function public.get_cancellation_targets(p_within interval default '7 days')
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
  from public.cancellation_candidates(p_within) r
  cross join lateral public.sms_usage(r.clinic_id) u
  -- Cancellations count against the same allowance as reminders.
  where r.queue_position <= greatest(
    least(u.daily_limit - u.used_today, u.monthly_limit - u.used_month), 0)
  order by r.starts_at;
$$;

revoke execute on function public.get_cancellation_targets(interval) from public, anon, authenticated;
grant execute on function public.get_cancellation_targets(interval) to service_role;

comment on function public.get_cancellation_targets(interval) is
  'Appointments cancelled after their reminder went out. Returns only what a cancellation SMS may contain; the message itself carries no patient name.';
