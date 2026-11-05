-- Delivery reports (docs/01-BACKEND.md § 6).
--
-- `status = 'sent'` has always meant "the provider accepted it", which is not
-- the same as "the patient's phone rang". A wrong number, a line that has been
-- cut off, a handset switched off for three days — all of them look like a
-- successful send until somebody asks the network.
--
-- The answer goes in its own columns rather than into `status`. `status` is
-- what WE did and is load-bearing: `sent` is what stops an appointment being
-- texted twice. Overwriting it with what the network later said would quietly
-- re-open every undelivered reminder for a second send.
alter table public.sms_logs
  add column delivery_status text
    check (delivery_status in ('waiting', 'delivered', 'undelivered')),
  -- Netgsm's own code, kept verbatim: `3` (bad number) and `15` (blacklisted)
  -- call for completely different actions, and collapsing them to
  -- "undelivered" would throw that away.
  add column delivery_code text,
  add column delivery_detail text,
  add column delivery_checked_at timestamptz;

create index sms_logs_awaiting_report_idx
  on public.sms_logs (sent_at)
  where status = 'sent'
    and provider_message_id is not null
    and (delivery_status is null or delivery_status = 'waiting');

-- ---------------------------------------------------------------------------
-- What still needs asking about
--
-- Only messages the provider accepted and gave an id for. A report is asked for
-- at most until the message is a week old: Netgsm keeps three months of them,
-- but a reminder for an appointment that has already happened is no longer
-- worth an API call.
-- ---------------------------------------------------------------------------
create or replace function public.pending_delivery_reports(p_limit int default 200)
returns table (id bigint, clinic_id uuid, provider text, provider_message_id text)
language sql
stable
security definer
set search_path = ''
as $$
  select s.id, s.clinic_id, s.provider, s.provider_message_id
  from public.sms_logs s
  where s.status = 'sent'
    and s.provider_message_id is not null
    and (s.delivery_status is null or s.delivery_status = 'waiting')
    and s.sent_at > now() - interval '7 days'
    -- Give the network a few minutes before asking; a report requested in the
    -- same second is always "waiting".
    and s.sent_at < now() - interval '15 minutes'
  order by s.sent_at
  limit p_limit;
$$;

revoke execute on function public.pending_delivery_reports(int) from public, anon, authenticated;
grant execute on function public.pending_delivery_reports(int) to service_role;

create or replace function public.apply_delivery_report(
  p_id bigint,
  p_status text,
  p_code text,
  p_detail text
)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.sms_logs
  set delivery_status = p_status,
      delivery_code = p_code,
      delivery_detail = p_detail,
      delivery_checked_at = now()
  where id = p_id;
$$;

revoke execute on function public.apply_delivery_report(bigint, text, text, text)
  from public, anon, authenticated;
grant execute on function public.apply_delivery_report(bigint, text, text, text) to service_role;

-- ---------------------------------------------------------------------------
-- The admin's own view of the SMS log
--
-- `sms_logs` is already readable by the clinic's admin through RLS. The usage
-- figures are not — `sms_usage` takes a clinic id and belongs to the service
-- role, so an admin-safe version reads the caller's own clinic and nobody
-- else's.
-- ---------------------------------------------------------------------------
create or replace function public.my_sms_usage()
returns table (used_today int, used_month int, daily_limit int, monthly_limit int)
language sql
stable
security definer
set search_path = public, extensions
as $$
  select u.used_today, u.used_month, u.daily_limit, u.monthly_limit
  from public.sms_usage(public.current_clinic_id()) u
  where public.is_admin();
$$;

grant execute on function public.my_sms_usage() to authenticated;

-- The failure notification now has somewhere to go.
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
        '/(tabs)/settings/sms',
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
