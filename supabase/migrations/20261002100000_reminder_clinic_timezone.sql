-- The reminder query hands back the clinic's timezone.
--
-- The sender needs it for the quiet-hours guard: a reminder may only go out
-- between 09:00 and 20:00, and "nine o'clock" means nine o'clock where the
-- clinic is, not where the server happens to be. Reading it per clinic rather
-- than from one environment variable keeps the rule right the day a second
-- clinic sits in a different zone.
--
-- A timezone name is not personal data, so the privacy guarantee this function
-- exists to enforce is unchanged: still no diagnosis, no note, no therapist.
-- The pgTAP test reads the column list and had to be updated deliberately.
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
  -- Returned alongside the number so the caller logs the same mask the
  -- database would produce, without a round trip per message.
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
    a.id,
    c.id,
    c.name,
    c.timezone,
    p.id,
    p.full_name,
    p.phone,
    public.mask_phone(p.phone),
    a.starts_at,
    to_char(a.starts_at at time zone c.timezone, 'HH24:MI')
  from public.appointments a
  join public.clinics c on c.id = a.clinic_id
  join public.patients p on p.id = a.patient_id
  where a.status = 'planned'
    and a.starts_at >= (p_date::timestamp at time zone c.timezone)
    and a.starts_at < ((p_date + 1)::timestamp at time zone c.timezone)
    -- No number, no reminder.
    and p.phone is not null
    and length(regexp_replace(p.phone, '\D', '', 'g')) >= 10
    -- Never text the same appointment twice.
    and not exists (
      select 1 from public.sms_logs s
      where s.appointment_id = a.id and s.status = 'sent'
    )
  order by a.starts_at;
$$;

revoke execute on function public.get_reminder_targets(date) from public, anon, authenticated;
grant execute on function public.get_reminder_targets(date) to service_role;

comment on function public.get_reminder_targets(date) is
  'Returns only the fields an SMS reminder may contain: patient name, phone, time, clinic name and the clinic timezone the quiet-hours guard needs. Diagnosis, notes and therapist are deliberately absent.';
