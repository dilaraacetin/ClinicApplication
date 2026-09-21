-- Work schedules and overtime.

create table public.work_schedules (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics (id) on delete cascade,
  therapist_id uuid not null references public.profiles (id) on delete cascade,
  -- 0 = Sunday … 6 = Saturday (same as Postgres `extract(dow)`).
  weekday int not null check (weekday between 0 and 6),
  starts_at time not null,
  ends_at time not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint work_schedules_ends_after_starts check (ends_at > starts_at),
  unique (therapist_id, weekday)
);

create index work_schedules_therapist_idx on public.work_schedules (therapist_id, weekday);

create trigger work_schedules_set_updated_at
  before update on public.work_schedules
  for each row execute function public.set_updated_at();

create table public.overtime_records (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics (id) on delete cascade,
  therapist_id uuid not null references public.profiles (id) on delete cascade,
  work_date date not null,
  minutes int not null check (minutes > 0),
  source_appointment_id uuid references public.appointments (id) on delete set null,
  description text,
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected')),
  approved_by uuid references public.profiles (id) on delete set null,
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- At most one overtime record is generated per appointment.
  unique (source_appointment_id)
);

create index overtime_records_therapist_date_idx
  on public.overtime_records (therapist_id, work_date);
create index overtime_records_pending_idx
  on public.overtime_records (clinic_id)
  where status = 'pending';

create trigger overtime_records_set_updated_at
  before update on public.overtime_records
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Overtime generation
--
-- When an appointment becomes 'completed', if the session ends after the
-- therapist's scheduled end for that day, a 'pending' record is created for the
-- difference. The admin approves or rejects it from the Therapist detail screen.
--
-- Times are evaluated in the clinic's time zone (Europe/Istanbul for Türkiye);
-- comparing in UTC would give the wrong answer across daylight-saving shifts.
-- ---------------------------------------------------------------------------

create or replace function public.appointments_track_overtime()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  clinic_tz text;
  local_end timestamp;
  work_date date;
  schedule_end time;
  overtime_minutes int;
begin
  if new.status <> 'completed' then
    return new;
  end if;

  if tg_op = 'UPDATE' and old.status = 'completed' then
    return new;
  end if;

  select c.timezone into clinic_tz
  from public.clinics c
  where c.id = new.clinic_id;

  local_end := new.ends_at at time zone coalesce(clinic_tz, 'Europe/Istanbul');
  work_date := local_end::date;

  select ws.ends_at into schedule_end
  from public.work_schedules ws
  where ws.therapist_id = new.therapist_id
    and ws.weekday = extract(dow from work_date)::int;

  -- Without a work schedule there is nothing to measure against, so no record is created.
  if schedule_end is null then
    return new;
  end if;

  overtime_minutes := ceil(
    extract(epoch from (local_end::time - schedule_end)) / 60.0
  )::int;

  if overtime_minutes <= 0 then
    return new;
  end if;

  insert into public.overtime_records (
    clinic_id, therapist_id, work_date, minutes, source_appointment_id, description
  )
  values (
    new.clinic_id,
    new.therapist_id,
    work_date,
    overtime_minutes,
    new.id,
    'Plan bitişi ' || to_char(schedule_end, 'HH24:MI')
      || ', seans bitişi ' || to_char(local_end, 'HH24:MI')
  )
  -- Re-completing the appointment does not create a second record.
  on conflict (source_appointment_id) do nothing;

  return new;
end;
$$;

create trigger appointments_track_overtime_trigger
  after insert or update of status on public.appointments
  for each row execute function public.appointments_track_overtime();

-- Only an admin may change the approval columns; the approver's identity and
-- timestamp are stamped by the server (a therapist cannot approve their own).
create or replace function public.overtime_records_stamp_approval()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status is distinct from old.status then
    if not public.is_admin() then
      raise exception 'Only an admin may change the status of an overtime record.';
    end if;
    new.approved_by := public.current_profile_id();
    new.approved_at := now();
  end if;
  return new;
end;
$$;

create trigger overtime_records_stamp_approval_trigger
  before update on public.overtime_records
  for each row execute function public.overtime_records_stamp_approval();
