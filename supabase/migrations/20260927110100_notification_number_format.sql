-- Turkish numbers in notification bodies.
--
-- The first version leaned on to_char's picture strings and produced
-- "Emre Kaya · 25.09.2026 · 1. sa" — a trailing decimal point for a whole hour
-- — and "9,300 TL", which reads as nine point three in Turkish. Both come from
-- the same mistake: a locale's separators are not a formatting mask.
create or replace function public.format_tr_number(p_value numeric)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    -- A whole number keeps no decimals at all: "1 sa", not "1,0 sa".
    when p_value = trunc(p_value)
      then replace(to_char(trunc(p_value), 'FM999G999G999G990'), ',', '.')
    else
      replace(to_char(trunc(p_value), 'FM999G999G999G990'), ',', '.')
      || ','
      || ltrim(to_char(abs(p_value - trunc(p_value)), 'FM0.9'), '0.')
  end;
$$;

comment on function public.format_tr_number(numeric) is
  'Turkish number formatting for notification bodies: dot for thousands, comma for the decimal.';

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
  hours := public.format_tr_number(new.minutes / 60.0) || ' sa';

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
        format('%s seans · %s iptal · %s ₺ tahsilat',
          (select count(*) from public.appointments a
           where a.clinic_id = clinic.id
             and a.starts_at >= clinic.day_start and a.starts_at < clinic.day_end
             and a.status = 'completed'),
          (select count(*) from public.appointments a
           where a.clinic_id = clinic.id
             and a.starts_at >= clinic.day_start and a.starts_at < clinic.day_end
             and a.status in ('cancelled', 'no_show')),
          (select public.format_tr_number(coalesce(sum(pay.amount), 0))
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
