-- SMS appointment reminders (docs/01-BACKEND.md § 6).
--
-- The message may carry the patient's name, the time and the clinic name and
-- nothing else. No diagnosis, no note, no therapist — a reminder travels over
-- a third party's network and must not leak a health fact.
--
-- That rule is enforced here rather than in the edge function:
-- `get_reminder_targets` returns exactly the fields a reminder is allowed to
-- contain, so the function has nothing sensitive to leak even by mistake.

create table public.sms_logs (
  id bigint generated always as identity primary key,
  clinic_id uuid not null references public.clinics (id) on delete cascade,
  -- Kept nullable: a log row outlives the appointment it was sent for.
  appointment_id uuid references public.appointments (id) on delete set null,
  patient_id uuid references public.patients (id) on delete set null,
  -- Never the full number: `0532 *** ** 01`.
  phone_masked text not null,
  -- The exact text that was sent, so a dispute can be settled. It contains
  -- only name, time and clinic name by construction.
  message text not null,
  status text not null check (status in ('sent', 'failed', 'skipped')),
  provider text,
  provider_message_id text,
  error text,
  sent_at timestamptz not null default now()
);

create index sms_logs_clinic_sent_at_idx on public.sms_logs (clinic_id, sent_at desc);
create index sms_logs_appointment_idx on public.sms_logs (appointment_id);

-- One reminder per appointment. A retried or double-fired cron run must not
-- text the same patient twice; a failed attempt can be retried after the failed
-- row is removed by an admin, which is deliberate friction.
create unique index sms_logs_one_per_appointment
  on public.sms_logs (appointment_id)
  where appointment_id is not null and status = 'sent';

alter table public.sms_logs enable row level security;

-- Only the admin reads the send history. There is no INSERT policy: rows are
-- written by the edge function under the service role, so a client cannot
-- forge a "we texted them" record.
create policy sms_logs_select on public.sms_logs
  for select to authenticated
  using (clinic_id = public.current_clinic_id() and public.is_admin());

revoke insert, update, delete on public.sms_logs from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Phone masking
-- ---------------------------------------------------------------------------

create or replace function public.mask_phone(p_phone text)
returns text
language sql
immutable
set search_path = ''
as $$
  -- Keeps the leading operator code and the final two digits, so a log line is
  -- still recognisable to staff without being a phone number.
  select case
    when p_phone is null then '—'
    when length(regexp_replace(p_phone, '\D', '', 'g')) < 6 then '***'
    else
      left(regexp_replace(p_phone, '\D', '', 'g'), 4)
      || ' *** ** '
      || right(regexp_replace(p_phone, '\D', '', 'g'), 2)
  end;
$$;

-- ---------------------------------------------------------------------------
-- What a reminder is allowed to know
--
-- `security definer` and granted to service_role only: the edge function runs
-- outside any user session, and no client role can call this.
-- ---------------------------------------------------------------------------

create or replace function public.get_reminder_targets(p_date date)
returns table (
  appointment_id uuid,
  clinic_id uuid,
  clinic_name text,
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
  'Returns only the fields an SMS reminder may contain: patient name, phone, time and clinic name. Diagnosis, notes and therapist are deliberately absent.';
