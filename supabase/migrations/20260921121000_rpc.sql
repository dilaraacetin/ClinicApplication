-- RPCs that let a screen fetch its data in a single call (docs/01-BACKEND.md § 4).
--
-- These functions are `security invoker`: the caller's RLS policies still apply,
-- so an RPC never opens a side door.

-- ---------------------------------------------------------------------------
-- Day summary (docs/02-MOBILE.md § 3.3)
-- ---------------------------------------------------------------------------
create or replace function public.get_day_summary(p_date date)
returns table (
  session_count int,
  completed_count int,
  cancelled_count int,
  ending_package_patients int,
  pending_payment_total numeric,
  pending_payment_patients int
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
      (p_date::timestamp at time zone clinic.timezone) as day_start,
      ((p_date + 1)::timestamp at time zone clinic.timezone) as day_end
    from clinic
  ),
  day_appointments as (
    select a.status
    from public.appointments a, bounds
    where a.starts_at >= bounds.day_start
      and a.starts_at < bounds.day_end
  ),
  balances as (
    -- The patient_balances view is subject to RLS, so a therapist only sees the
    -- figures of patients they can access.
    select pb.remaining_sessions, pb.balance_due
    from public.patient_balances pb
    join public.patients p on p.id = pb.patient_id
    where p.is_active
  )
  select
    (select count(*) from day_appointments)::int,
    (select count(*) from day_appointments where status = 'completed')::int,
    (select count(*) from day_appointments where status = 'cancelled')::int,
    -- "Package running out": 2 or fewer sessions left, but not yet exhausted.
    (select count(*) from balances where remaining_sessions between 1 and 2)::int,
    (select coalesce(sum(balance_due), 0) from balances where balance_due > 0),
    (select count(*) from balances where balance_due > 0)::int;
$$;

grant execute on function public.get_day_summary(date) to authenticated;

-- ---------------------------------------------------------------------------
-- Team & overtime screen (docs/02-MOBILE.md § 3.9)
--
-- In one call: today's session count per therapist, live status, planned vs
-- actual minutes for the week and pending overtime — so mobile does not have to
-- fire four or five separate queries.
-- ---------------------------------------------------------------------------
create or replace function public.get_team_overview(p_week_start date)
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
    -- Live status: the patient and room of the appointment currently in progress.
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
    -- The next appointment (later today).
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
    -- Planned for the week: total duration from the work schedule.
    (
      select coalesce(
        sum(extract(epoch from (ws.ends_at - ws.starts_at)) / 60), 0
      )::int
      from public.work_schedules ws
      where ws.therapist_id = t.id
    ),
    -- Actual for the week: total duration of completed sessions.
    (
      select coalesce(
        sum(extract(epoch from (a.ends_at - a.starts_at)) / 60), 0
      )::int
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

-- ---------------------------------------------------------------------------
-- Recurring appointment generation (docs/01-BACKEND.md § 4)
--
-- For a series such as "every Tue/Thu at 10:00", conflicting slots are skipped
-- and reported in the result row; one conflict does not fail the whole series.
-- The generated appointments are linked by a shared recurrence_group_id.
-- ---------------------------------------------------------------------------
create or replace function public.create_appointment_series(
  p_patient_id uuid,
  p_therapist_id uuid,
  p_room_id uuid,
  p_start_date date,
  p_time time,
  p_duration_minutes int,
  -- 0 = Sunday … 6 = Saturday. If left empty, only p_start_date is generated.
  p_weekdays int[] default null,
  p_occurrences int default 1
)
returns table (
  appointment_id uuid,
  starts_at timestamptz,
  created boolean,
  reason text
)
language plpgsql
set search_path = public, extensions
as $$
declare
  clinic_id_v uuid;
  clinic_tz text;
  group_id uuid := gen_random_uuid();
  cursor_date date := p_start_date;
  made int := 0;
  guard int := 0;
  slot_start timestamptz;
  slot_end timestamptz;
  new_id uuid;
begin
  if p_occurrences < 1 or p_occurrences > 104 then
    raise exception 'The repeat count must be between 1 and 104.';
  end if;
  if p_duration_minutes < 5 or p_duration_minutes > 480 then
    raise exception 'The session duration must be between 5 and 480 minutes.';
  end if;

  select c.id, c.timezone into clinic_id_v, clinic_tz
  from public.clinics c
  where c.id = public.current_clinic_id();

  if clinic_id_v is null then
    raise exception 'No active session.';
  end if;

  -- Guard: with a weekday selection, never look more than 2 years ahead.
  while made < p_occurrences and guard < 800 loop
    guard := guard + 1;

    if p_weekdays is null
       or array_length(p_weekdays, 1) is null
       or extract(dow from cursor_date)::int = any (p_weekdays) then

      slot_start := (cursor_date + p_time) at time zone clinic_tz;
      slot_end := slot_start + make_interval(mins => p_duration_minutes);

      begin
        insert into public.appointments (
          clinic_id, patient_id, therapist_id, room_id,
          starts_at, ends_at, recurrence_group_id, created_by
        )
        values (
          clinic_id_v, p_patient_id, p_therapist_id, p_room_id,
          slot_start, slot_end, group_id, public.current_profile_id()
        )
        returning id into new_id;

        appointment_id := new_id;
        starts_at := slot_start;
        created := true;
        reason := null;
      exception
        when exclusion_violation then
          -- The room or therapist is busy at that time; skip the slot, keep the series going.
          appointment_id := null;
          starts_at := slot_start;
          created := false;
          reason := 'Bu saatte salon veya terapist dolu.';
      end;

      made := made + 1;
      return next;
    end if;

    cursor_date := cursor_date + 1;
  end loop;
end;
$$;

grant execute on function public.create_appointment_series(
  uuid, uuid, uuid, date, time, int, int[], int
) to authenticated;

-- ---------------------------------------------------------------------------
-- Overtime approval (Therapist detail screen)
-- ---------------------------------------------------------------------------
create or replace function public.approve_overtime(p_overtime_id uuid, p_approved boolean)
returns void
language sql
set search_path = public, extensions
as $$
  update public.overtime_records
  set status = case when p_approved then 'approved' else 'rejected' end
  where id = p_overtime_id;
$$;

grant execute on function public.approve_overtime(uuid, boolean) to authenticated;
