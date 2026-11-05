-- ===========================================================================
-- What produces a notification (docs/05 § 2, the catalogue's "Tetik" column)
--
-- Five kinds come from database triggers, so they fire whichever client caused
-- them — the app, a script, or a future integration. Three are generated on a
-- schedule and live in the functions at the bottom, which the sender calls.
--
-- Every one of them goes through `queue_notification`, which checks the
-- recipient's preference and writes the row. Nothing here touches push text.
-- ===========================================================================

-- A therapist's own name for a patient, for the in-app body. This is exactly
-- the kind of text that may never reach a push.
create or replace function public.notification_patient_name(p_patient_id uuid)
returns text
language sql
stable
set search_path = ''
as $$
  select p.full_name from public.patients p where p.id = p_patient_id;
$$;

-- Local clock, because "09:00" means the clinic's nine o'clock.
create or replace function public.notification_local_time(p_at timestamptz, p_clinic uuid)
returns text
language sql
stable
set search_path = ''
as $$
  select to_char(p_at at time zone c.timezone, 'DD.MM HH24:MI')
  from public.clinics c
  where c.id = p_clinic;
$$;

-- ---------------------------------------------------------------------------
-- appointment_assigned / appointment_changed / appointment_cancelled
-- ---------------------------------------------------------------------------
create or replace function public.appointments_notify()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  patient_name text;
  when_text text;
  admin_id uuid;
begin
  patient_name := public.notification_patient_name(new.patient_id);
  when_text := public.notification_local_time(new.starts_at, new.clinic_id);

  if tg_op = 'INSERT' then
    -- A therapist who booked their own slot already knows about it.
    if new.therapist_id is distinct from new.created_by then
      perform public.queue_notification(
        new.therapist_id,
        'appointment_assigned',
        'Yeni randevu',
        format('%s · %s', when_text, patient_name),
        '/(tabs)/calendar'
      );
    end if;
    return null;
  end if;

  -- A cancellation or a no-show is the admin's business, whoever caused it.
  if new.status in ('cancelled', 'no_show') and old.status is distinct from new.status then
    for admin_id in
      select p.id from public.profiles p
      where p.clinic_id = new.clinic_id and p.role = 'admin' and p.is_active
    loop
      perform public.queue_notification(
        admin_id,
        'appointment_cancelled',
        case when new.status = 'cancelled' then 'Randevu iptal edildi' else 'Hasta gelmedi' end,
        format('%s · %s', when_text, patient_name),
        '/(tabs)/calendar',
        -- One per appointment per outcome, however many times it is re-saved.
        new.id::text || ':' || new.status
      );
    end loop;

    -- The therapist hears about their own cancelled slot too.
    perform public.queue_notification(
      new.therapist_id,
      'appointment_changed',
      'Randevunuz iptal edildi',
      format('%s · %s', when_text, patient_name),
      '/(tabs)/calendar'
    );
    return null;
  end if;

  -- Moved: a different time, room, or therapist.
  if new.status <> 'cancelled' and (
       old.starts_at is distinct from new.starts_at
    or old.ends_at is distinct from new.ends_at
    or old.room_id is distinct from new.room_id
    or old.therapist_id is distinct from new.therapist_id
  ) then
    perform public.queue_notification(
      new.therapist_id,
      'appointment_changed',
      'Randevu güncellendi',
      format('%s · %s', when_text, patient_name),
      '/(tabs)/calendar'
    );

    -- Handed to someone else: the therapist losing it needs to know as much as
    -- the one gaining it.
    if old.therapist_id is distinct from new.therapist_id then
      perform public.queue_notification(
        old.therapist_id,
        'appointment_changed',
        'Randevu başka terapiste aktarıldı',
        format('%s · %s', when_text, patient_name),
        '/(tabs)/calendar'
      );
    end if;
  end if;

  return null;
end;
$$;

create trigger appointments_notify_insert_trigger
  after insert on public.appointments
  for each row execute function public.appointments_notify();

create trigger appointments_notify_update_trigger
  after update of starts_at, ends_at, room_id, therapist_id, status
  on public.appointments
  for each row execute function public.appointments_notify();

-- ---------------------------------------------------------------------------
-- overtime_pending / overtime_approved
-- ---------------------------------------------------------------------------
create or replace function public.overtime_notify()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  admin_id uuid;
  hours text;
begin
  hours := trim(to_char(new.minutes / 60.0, 'FM990.9')) || ' sa';

  if tg_op = 'INSERT' then
    for admin_id in
      select p.id from public.profiles p
      where p.clinic_id = new.clinic_id and p.role = 'admin' and p.is_active
    loop
      perform public.queue_notification(
        admin_id,
        'overtime_pending',
        'Onay bekleyen mesai',
        format('%s · %s · %s',
               (select full_name from public.profiles where id = new.therapist_id),
               to_char(new.work_date, 'DD.MM.YYYY'),
               hours),
        '/team/' || new.therapist_id::text,
        new.id::text
      );
    end loop;
    return null;
  end if;

  if old.status = 'pending' and new.status <> 'pending' then
    perform public.queue_notification(
      new.therapist_id,
      'overtime_approved',
      case when new.status = 'approved' then 'Mesainiz onaylandı' else 'Mesainiz reddedildi' end,
      format('%s · %s', to_char(new.work_date, 'DD.MM.YYYY'), hours),
      '/team/' || new.therapist_id::text,
      new.id::text || ':' || new.status
    );
  end if;

  return null;
end;
$$;

create trigger overtime_notify_insert_trigger
  after insert on public.overtime_records
  for each row execute function public.overtime_notify();

create trigger overtime_notify_update_trigger
  after update of status on public.overtime_records
  for each row execute function public.overtime_notify();

-- ---------------------------------------------------------------------------
-- The scheduled three
--
-- Called by the sender on a cron tick rather than by pg_cron, so the service
-- role key stays in supabase/docker/.env and out of the database — the same
-- reasoning as supabase/cron/send-reminders.sh.
-- ---------------------------------------------------------------------------

/** Every morning: how many sessions the therapist has today. */
create or replace function public.generate_daily_agenda()
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  produced int := 0;
  row record;
begin
  for row in
    select
      p.id as therapist_id,
      c.timezone,
      (now() at time zone c.timezone)::date as today,
      count(a.id) filter (where a.status <> 'cancelled') as sessions,
      min(a.starts_at) filter (where a.status <> 'cancelled') as first_at
    from public.profiles p
    join public.clinics c on c.id = p.clinic_id
    left join public.appointments a
      on a.therapist_id = p.id
     and a.starts_at >= ((now() at time zone c.timezone)::date::timestamp at time zone c.timezone)
     and a.starts_at < (((now() at time zone c.timezone)::date + 1)::timestamp at time zone c.timezone)
    where p.role = 'therapist' and p.is_active
    group by p.id, c.timezone
  loop
    -- A day with no sessions needs no morning message.
    continue when row.sessions = 0;

    if public.queue_notification(
      row.therapist_id,
      'daily_agenda',
      format('Bugün %s seansınız var', row.sessions),
      format('İlk seans %s',
             to_char(row.first_at at time zone row.timezone, 'HH24:MI')),
      '/(tabs)/calendar',
      row.today::text
    ) is not null then
      produced := produced + 1;
    end if;
  end loop;

  return produced;
end;
$$;

/** Every evening: the day in three numbers, for the admin. */
create or replace function public.generate_daily_summary()
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  produced int := 0;
  clinic record;
  admin record;
begin
  for clinic in
    select c.id, c.timezone,
           (now() at time zone c.timezone)::date as today,
           ((now() at time zone c.timezone)::date::timestamp at time zone c.timezone) as day_start,
           (((now() at time zone c.timezone)::date + 1)::timestamp at time zone c.timezone) as day_end
    from public.clinics c
  loop
    for admin in
      select p.id
      from public.profiles p
      where p.clinic_id = clinic.id and p.role = 'admin' and p.is_active
    loop
      if public.queue_notification(
        admin.id,
        'daily_summary',
        'Günün özeti',
        format('%s seans tamamlandı · %s iptal · %s TL tahsilat',
          (select count(*) from public.appointments a
           where a.clinic_id = clinic.id
             and a.starts_at >= clinic.day_start and a.starts_at < clinic.day_end
             and a.status = 'completed'),
          (select count(*) from public.appointments a
           where a.clinic_id = clinic.id
             and a.starts_at >= clinic.day_start and a.starts_at < clinic.day_end
             and a.status in ('cancelled', 'no_show')),
          (select trim(to_char(coalesce(sum(pay.amount), 0), 'FM999G999G990'))
           from public.payments pay
           where pay.clinic_id = clinic.id
             and pay.paid_at >= clinic.day_start and pay.paid_at < clinic.day_end)),
        '/day-summary',
        clinic.today::text
      ) is not null then
        produced := produced + 1;
      end if;
    end loop;
  end loop;

  return produced;
end;
$$;

/**
 * Two hours after a session ended, if the note is still missing.
 *
 * `dedupe_key` is the appointment, so a therapist is nagged once and not once
 * per cron tick; and the note's existence is checked at generation time, so
 * writing it up in the meantime means no reminder at all.
 */
create or replace function public.generate_note_reminders()
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  produced int := 0;
  row record;
begin
  for row in
    select a.id, a.therapist_id, a.clinic_id, a.starts_at, a.patient_id
    from public.appointments a
    where a.status = 'completed'
      and a.ends_at <= now() - interval '2 hours'
      -- A week back is plenty; older gaps are a conversation, not a nudge.
      and a.ends_at > now() - interval '7 days'
      and not exists (
        select 1 from public.session_notes n where n.appointment_id = a.id
      )
  loop
    if public.queue_notification(
      row.therapist_id,
      'note_missing',
      'Seans notu bekliyor',
      format('%s · %s',
             public.notification_local_time(row.starts_at, row.clinic_id),
             public.notification_patient_name(row.patient_id)),
      '/session-note/' || row.id::text,
      row.id::text
    ) is not null then
      produced := produced + 1;
    end if;
  end loop;

  return produced;
end;
$$;

revoke all on function public.generate_daily_agenda() from public, authenticated, anon;
revoke all on function public.generate_daily_summary() from public, authenticated, anon;
revoke all on function public.generate_note_reminders() from public, authenticated, anon;

grant execute on function public.generate_daily_agenda() to service_role;
grant execute on function public.generate_daily_summary() to service_role;
grant execute on function public.generate_note_reminders() to service_role;
