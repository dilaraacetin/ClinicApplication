-- Notify clinic admins when SMS sending fails, so a wrong password or an
-- empty credit balance is noticed before patients start missing appointments.
insert into public.notification_types
  (type, audience, push_title, push_body, label, description, sort_order)
values
  ('sms_failed', 'admin',
   'SMS gönderiminde sorun var',
   'Ayrıntılar için uygulamayı açın.',
   'SMS gönderim hatası',
   'Randevu hatırlatması gönderilemediğinde haber verilir.',
   9);

-- ---------------------------------------------------------------------------
-- One summary notification per admin, per clinic, per day rather than one per
-- failed message: an account out of credit fails every reminder at once.
-- The body carries the provider's error, which tells the admin what to fix.
-- ---------------------------------------------------------------------------
create or replace function public.report_sms_failures(p_date date)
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
    select
      s.clinic_id,
      c.timezone,
      count(*)::int as failures,
      -- The most recent error is enough to act on.
      (array_agg(s.error order by s.sent_at desc))[1] as last_error
    from public.sms_logs s
    join public.clinics c on c.id = s.clinic_id
    where s.status = 'failed'
      and s.sent_at >= (date_trunc('day', now() at time zone c.timezone) at time zone c.timezone)
    group by s.clinic_id, c.timezone
  loop
    for admin in
      select p.id
      from public.profiles p
      where p.clinic_id = clinic.clinic_id and p.role = 'admin' and p.is_active
    loop
      if public.queue_notification(
        admin.id,
        'sms_failed',
        format('%s SMS gönderilemedi', clinic.failures),
        coalesce(clinic.last_error, 'Sağlayıcı hata döndürdü.'),
        -- No destination: there is no SMS log screen.
        null,
        (now() at time zone clinic.timezone)::date::text
      ) is not null then
        produced := produced + 1;
      end if;
    end loop;
  end loop;

  return produced;
end;
$$;

revoke execute on function public.report_sms_failures(date) from public, anon, authenticated;
grant execute on function public.report_sms_failures(date) to service_role;
