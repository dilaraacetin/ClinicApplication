-- Per-day figures behind the therapist detail screen's weekly chart
-- (docs/02-MOBILE.md § 3.10).
--
-- `get_team_overview` returns one weekly total per therapist, which is enough
-- for the team list but not for the day-by-day bars. This function returns the
-- seven days of a week for one therapist, so the chart is a single round trip.
--
-- `security invoker`, like the other RPCs: a therapist sees only their own
-- appointments and overtime, an admin sees everyone's.

create or replace function public.get_therapist_week(
  p_therapist_id uuid,
  p_week_start date
)
returns table (
  day date,
  -- Minutes the work schedule allocates to that weekday.
  planned_minutes int,
  -- Minutes actually delivered: completed appointments only.
  worked_minutes int,
  -- Approved and pending overtime recorded for that day.
  overtime_minutes int,
  -- Sessions delivered that day, for the "n seans" label under each bar.
  session_count int
)
language sql
stable
set search_path = public, extensions
as $$
  with clinic as (
    select c.timezone
    from public.clinics c
    where c.id = public.current_clinic_id()
  ),
  days as (
    select
      (p_week_start + offset_days)::date as day
    from generate_series(0, 6) as offset_days
  ),
  bounds as (
    select
      d.day,
      (d.day::timestamp at time zone clinic.timezone) as day_start,
      ((d.day + 1)::timestamp at time zone clinic.timezone) as day_end
    from days d, clinic
  )
  select
    b.day,
    coalesce(
      (
        select (extract(epoch from (ws.ends_at - ws.starts_at)) / 60)::int
        from public.work_schedules ws
        where ws.therapist_id = p_therapist_id
          and ws.weekday = extract(dow from b.day)::int
      ),
      0
    ) as planned_minutes,
    coalesce(
      (
        select sum(extract(epoch from (a.ends_at - a.starts_at)) / 60)::int
        from public.appointments a
        where a.therapist_id = p_therapist_id
          and a.status = 'completed'
          and a.starts_at >= b.day_start
          and a.starts_at < b.day_end
      ),
      0
    ) as worked_minutes,
    coalesce(
      (
        select sum(o.minutes)::int
        from public.overtime_records o
        where o.therapist_id = p_therapist_id
          and o.work_date = b.day
          and o.status <> 'rejected'
      ),
      0
    ) as overtime_minutes,
    coalesce(
      (
        select count(*)::int
        from public.appointments a
        where a.therapist_id = p_therapist_id
          and a.status = 'completed'
          and a.starts_at >= b.day_start
          and a.starts_at < b.day_end
      ),
      0
    ) as session_count
  from bounds b
  order by b.day;
$$;

grant execute on function public.get_therapist_week(uuid, date) to authenticated;
