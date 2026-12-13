-- Durable claims for the SMS and push senders, so overlapping runs do not do
-- the same work twice. The expensive step happens outside the database and the
-- edge functions use separate PostgREST transactions, so a lock cannot cover
-- it; a claim row is written before the work starts.

-- ---------------------------------------------------------------------------
-- SMS: the claim is a 'pending' log row written before the provider call. The
-- unique index covers 'pending', so an overlapping run's insert collides and
-- it skips the target. The row becomes 'sent' or 'failed' afterwards.
-- 'pending' does not count towards the allowance (sms_usage counts 'sent' and
-- 'failed'): nothing has been billed yet.
-- ---------------------------------------------------------------------------
alter table public.sms_logs
  drop constraint sms_logs_status_check;

alter table public.sms_logs
  add constraint sms_logs_status_check
  check (status in ('pending', 'sent', 'failed', 'skipped'));

drop index public.sms_logs_one_per_appointment;

create unique index sms_logs_one_per_appointment
  on public.sms_logs (appointment_id, kind)
  where appointment_id is not null and status in ('pending', 'sent');

comment on index public.sms_logs_one_per_appointment is
  'One live SMS per appointment per kind. Covers pending as well as sent, so '
  'a second run colliding here has not yet called the provider.';

-- ---------------------------------------------------------------------------
-- Releasing abandoned claims. A run that dies after claiming leaves a pending
-- row that blocks the appointment forever, and an index predicate cannot use
-- now(), so the sender calls this at the start of every run.
--
-- A released claim becomes 'failed': delivery is unknown, and 'failed' counts
-- against the retry budget, so a target that keeps crashing the run is tried
-- twice, not forever. Fifteen minutes exceeds any normal run.
-- ---------------------------------------------------------------------------
create or replace function public.release_stale_sms_claims()
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  released int;
begin
  update public.sms_logs
  set status = 'failed',
      error = 'Gönderim tamamlanmadı (çalışma yarıda kaldı).'
  where status = 'pending'
    and sent_at < now() - interval '15 minutes';

  get diagnostics released = row_count;
  return released;
end;
$$;

revoke execute on function public.release_stale_sms_claims() from public, anon, authenticated;
grant execute on function public.release_stale_sms_claims() to service_role;

-- ---------------------------------------------------------------------------
-- Push: reading and claiming happen in one statement. With `for update skip
-- locked` a concurrent run neither waits nor sees claimed rows; it takes the
-- next ones or nothing. A claim older than five minutes is offered again, so a
-- crashed run delays pushes rather than dropping them.
-- ---------------------------------------------------------------------------
alter table public.notifications
  add column claimed_at timestamptz;

comment on column public.notifications.claimed_at is
  'Set when a sender takes this row for pushing. Distinct from pushed_at, '
  'which means the push has actually gone out; a row claimed more than five '
  'minutes ago is treated as abandoned and offered again.';

-- Served by the existing index on notifications (created_at) where pushed_at
-- is null.

-- `title` and `body` are deliberately absent from the result: they can carry
-- a patient's name and the sender does not need them.
create or replace function public.pending_push_notifications(p_limit int default 200)
returns table (
  id uuid,
  recipient_id uuid,
  type text,
  deep_link text,
  push_title text,
  push_body text,
  tokens text[]
)
language sql
security definer
set search_path = ''
as $$
  with picked as (
    select n.id
    from public.notifications n
    where n.pushed_at is null
      and (n.claimed_at is null or n.claimed_at < now() - interval '5 minutes')
      -- Skip an old backlog; the notification centre still lists it.
      and n.created_at > now() - interval '1 day'
    order by n.created_at
    limit p_limit
    for update skip locked
  ),
  claimed as (
    update public.notifications n
    set claimed_at = now()
    where n.id in (select picked.id from picked)
    returning n.id, n.recipient_id, n.type, n.deep_link, n.created_at
  )
  select
    c.id,
    c.recipient_id,
    c.type,
    c.deep_link,
    t.push_title,
    t.push_body,
    coalesce(
      array(
        select d.expo_push_token
        from public.device_tokens d
        join public.profiles p on p.user_id = d.user_id
        where p.id = c.recipient_id
      ),
      array[]::text[]
    )
  from claimed c
  join public.notification_types t on t.type = c.type
  order by c.created_at;
$$;

revoke all on function public.pending_push_notifications(int) from public, authenticated, anon;
grant execute on function public.pending_push_notifications(int) to service_role;

-- ---------------------------------------------------------------------------
-- What a recipient may change about their own notification: an allowlist, like
-- clinics_restrict_columns, so new columns such as `pushed_at` and `claimed_at`
-- are protected by default. Otherwise a recipient could mark a notification as
-- pushed and the sender would skip it.
-- ---------------------------------------------------------------------------
create or replace function public.notifications_restrict_update()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  changed text[];
begin
  if current_setting('role', true) = 'service_role' then
    return new;
  end if;

  select array_agg(n.key order by n.key)
  into changed
  from jsonb_each(to_jsonb(new)) n
  where n.value is distinct from (to_jsonb(old) -> n.key)
    -- The recipient may only mark it read.
    and n.key <> 'read_at';

  if changed is not null then
    raise exception
      'Bildirimde yalnızca okundu bilgisi değiştirilebilir. Reddedilen: %',
      array_to_string(changed, ', ')
      using errcode = '42501';
  end if;

  return new;
end;
$$;
