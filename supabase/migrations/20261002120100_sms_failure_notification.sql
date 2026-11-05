-- Somebody is told when the SMS stops working (docs/05 catalogue).
--
-- A failed reminder used to be a row in a table nobody reads. The clinic's
-- first sign of a wrong password or an empty credit balance would be a patient
-- who did not turn up — so the failure now reaches the admin the same way
-- everything else does.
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
-- Turns today's failures into one notification per admin, per clinic, per day.
--
-- Deliberately a summary rather than one notification per failed message: when
-- the account is out of credit every reminder fails at once, and forty
-- notifications say nothing that one does not.
--
-- The body carries the provider's own error, because that is what tells an
-- admin whether to top up the account or fix a number.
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
      -- One example is enough to act on; the rest are the same error.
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
        -- No destination yet: the SMS log has no screen. The body says what
        -- happened, which is what an admin needs in order to act.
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
