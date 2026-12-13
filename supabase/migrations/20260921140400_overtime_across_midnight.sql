-- Overtime for sessions that run past midnight.
--
-- The work date is taken from the session start (the shift it belongs to), and
-- full timestamps are compared rather than clock times, so a session ending at
-- 00:30 against an 18:00 schedule end still yields overtime.

create or replace function public.appointments_track_overtime()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  clinic_tz text;
  local_start timestamp;
  local_end timestamp;
  work_date date;
  schedule_end time;
  schedule_end_ts timestamp;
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

  clinic_tz := coalesce(clinic_tz, 'Europe/Istanbul');
  local_start := new.starts_at at time zone clinic_tz;
  local_end := new.ends_at at time zone clinic_tz;

  -- The shift is the one the session started in, even if it ended after midnight.
  work_date := local_start::date;

  select ws.ends_at into schedule_end
  from public.work_schedules ws
  where ws.therapist_id = new.therapist_id
    and ws.weekday = extract(dow from work_date)::int;

  -- Without a work schedule there is nothing to measure against, so no record is created.
  if schedule_end is null then
    return new;
  end if;

  schedule_end_ts := work_date + schedule_end;

  if local_end <= schedule_end_ts then
    return new;
  end if;

  overtime_minutes := ceil(
    extract(epoch from (local_end - schedule_end_ts)) / 60.0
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
