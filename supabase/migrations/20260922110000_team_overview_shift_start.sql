-- Adds today's shift boundaries to the team overview, so a therapist whose
-- shift has not started yet can be shown as such.
--
-- Postgres cannot widen a RETURNS TABLE in place, so the function is dropped
-- and recreated.

drop function if exists public.get_team_overview(date);

create function public.get_team_overview(p_week_start date)
returns table (
  therapist_id uuid,
  full_name text,
  title text,
  employment_type text,
  today_sessions int,
  today_cancelled int,
  current_patient_name text,
  current_room_label text,
  next_starts_at timestamptz,
  next_room_label text,
  -- Today's shift boundaries in the clinic's timezone, null on a day off.
  shift_starts_at time,
  shift_ends_at time,
  planned_minutes int,
  worked_minutes int,
  pending_overtime_minutes int
)
language sql
stable
set search_path = public, extensions
as $$
  with clinic as (
    select c.id, c.timezone
    from public.clinics c
    where c.id = public.current_clinic_id()
  ),
  bounds as (
    select
      (current_date::timestamp at time zone clinic.timezone) as today_start,
      ((current_date + 1)::timestamp at time zone clinic.timezone) as today_end,
      (p_week_start::timestamp at time zone clinic.timezone) as week_start,
      ((p_week_start + 7)::timestamp at time zone clinic.timezone) as week_end
    from clinic
  ),
  therapists as (
    select p.id, p.full_name, p.title, p.employment_type
    from public.profiles p
    where p.clinic_id = public.current_clinic_id()
      and p.role = 'therapist'
      and p.is_active
  )
  select
    t.id,
    t.full_name,
    t.title,
    t.employment_type,
    (
      select count(*)::int
      from public.appointments a, bounds b
      where a.therapist_id = t.id
        and a.starts_at >= b.today_start and a.starts_at < b.today_end
        and a.status <> 'cancelled'
    ),
    (
      select count(*)::int
      from public.appointments a, bounds b
      where a.therapist_id = t.id
        and a.starts_at >= b.today_start and a.starts_at < b.today_end
        and a.status = 'cancelled'
    ),
    (
      select pt.full_name
      from public.appointments a
      join public.patients pt on pt.id = a.patient_id
      where a.therapist_id = t.id
        and a.status <> 'cancelled'
        and now() >= a.starts_at and now() < a.ends_at
      limit 1
    ),
    (
      select rl.label
      from public.appointments a
      join public.room_labels rl on rl.room_id = a.room_id
      where a.therapist_id = t.id
        and a.status <> 'cancelled'
        and now() >= a.starts_at and now() < a.ends_at
      limit 1
    ),
    (
      select a.starts_at
      from public.appointments a, bounds b
      where a.therapist_id = t.id
        and a.status <> 'cancelled'
        and a.starts_at > now()
        and a.starts_at < b.today_end
      order by a.starts_at
      limit 1
    ),
    (
      select rl.label
      from public.appointments a
      join public.room_labels rl on rl.room_id = a.room_id, bounds b
      where a.therapist_id = t.id
        and a.status <> 'cancelled'
        and a.starts_at > now()
        and a.starts_at < b.today_end
      order by a.starts_at
      limit 1
    ),
    (
      select ws.starts_at
      from public.work_schedules ws
      where ws.therapist_id = t.id
        and ws.weekday = extract(dow from current_date)::int
    ),
    (
      select ws.ends_at
      from public.work_schedules ws
      where ws.therapist_id = t.id
        and ws.weekday = extract(dow from current_date)::int
    ),
    (
      select coalesce(sum(extract(epoch from (ws.ends_at - ws.starts_at)) / 60), 0)::int
      from public.work_schedules ws
      where ws.therapist_id = t.id
    ),
    (
      select coalesce(sum(extract(epoch from (a.ends_at - a.starts_at)) / 60), 0)::int
      from public.appointments a, bounds b
      where a.therapist_id = t.id
        and a.starts_at >= b.week_start and a.starts_at < b.week_end
        and a.status = 'completed'
    ),
    (
      select coalesce(sum(o.minutes), 0)::int
      from public.overtime_records o
      where o.therapist_id = t.id
        and o.status = 'pending'
    )
  from therapists t
  order by t.full_name;
$$;

grant execute on function public.get_team_overview(date) to authenticated;
