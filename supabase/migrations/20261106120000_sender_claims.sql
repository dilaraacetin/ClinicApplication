-- ===========================================================================
-- Findings B5 and B6 from docs/test-raporu-2026-10-02.md
--
-- Two senders with the same flaw: they read a list of work, acted on it, and
-- only then wrote down that it was done. Nothing in between said "this one is
-- mine". Two runs overlapping — a cron firing twice, or one run taking longer
-- than the gap to the next — therefore did the same work twice.
--
-- The difference between these and the locking fixes in 20261106100000 is
-- that the expensive part happens OUTSIDE the database: an SMS costs money the
-- moment the provider accepts it, and a push has already buzzed a phone. A
-- lock cannot help, because the edge functions reach the database through
-- separate PostgREST calls and each one is its own transaction. What is needed
-- is a durable claim: a row that says the work is taken, written before the
-- work starts.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- B5 · a reminder could be sent, and billed, twice
--
-- The sender called the provider and then inserted the log row. The unique
-- index refused the second log, which reads like protection and is not: the
-- message had already gone out and been charged for. Measured in the report:
-- 5 appointments produced 10 SMS to the provider and 5 log rows, on all 5
-- attempts.
--
-- The claim is a log row written BEFORE the provider call, with status
-- 'pending'. Widening the unique index to cover it means the second run's
-- insert collides, so it skips that target instead of texting the patient
-- again. The row is then updated to 'sent' or 'failed' once the provider has
-- answered.
--
-- 'pending' deliberately does NOT count towards a clinic's SMS allowance
-- (sms_usage counts 'sent' and 'failed'): a claim that has not reached the
-- provider has cost nothing yet.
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
-- A claim that nobody finished
--
-- If a run dies between the claim and the provider's answer, the pending row
-- stays, and because the unique index covers pending, that appointment can
-- never be texted again. An index predicate cannot expire by itself — now()
-- is not immutable — so releasing the claim has to be an explicit step, and
-- the sender takes it at the start of every run.
--
-- A released claim becomes 'failed' rather than disappearing. Two reasons: it
-- is genuinely unknown whether the provider got the message, and 'failed'
-- counts against the retry budget in reminder_candidates, so a target that
-- keeps killing the run is attempted twice and then left alone instead of
-- forever.
--
-- Fifteen minutes is longer than any run should take and short enough that a
-- crash during the evening batch still clears before the next morning's.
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
-- B6 · every push delivered twice
--
-- pending_push_notifications was a plain select, and pushed_at was written
-- only after the push had gone out. Two concurrent runs read the same rows:
-- in the report, both runs got all 20 of the same notifications, on all 5
-- attempts.
--
-- Reading and claiming now happen in one statement. `for update skip locked`
-- is what makes it work: the second run does not wait for the first and does
-- not see its rows either — it takes the next ones, or nothing.
--
-- The five-minute reclaim window is the crash case again. A run that dies
-- after claiming delays those pushes by five minutes instead of dropping
-- them, and the notification centre has had them all along regardless.
-- ---------------------------------------------------------------------------
alter table public.notifications
  add column claimed_at timestamptz;

comment on column public.notifications.claimed_at is
  'Set when a sender takes this row for pushing. Distinct from pushed_at, '
  'which means the push has actually gone out; a row claimed more than five '
  'minutes ago is treated as abandoned and offered again.';

-- The index this query needs, `notifications (created_at) where pushed_at is
-- null`, already exists from 20260927100000 and still serves the claiming
-- version unchanged.

-- The note on the original still holds and is the more important half of this
-- function: `title` and `body` are ABSENT from the result. They are the part
-- that carries a patient's name, and the sender has no use for them.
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
      -- A backlog from an outage is not worth waking anyone for; the centre
      -- still has every one of them.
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
-- What a recipient may change about their own notification
--
-- The old guard listed the columns that must not change, which meant any
-- column added later was editable until somebody remembered to add it. That
-- had already happened: `pushed_at` was not on the list, so a recipient could
-- mark their own notification as pushed and the sender would skip it. Checked
-- against the running stack before this migration — the UPDATE succeeded.
--
-- `claimed_at` would have been the second instance of the same mistake, so
-- the guard is inverted instead. Naming what may change, the way
-- clinics_restrict_columns does, means every future column is protected
-- without anyone having to think about it.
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
    -- Marking it read is the only thing the recipient does to it. The rest is
    -- the record of what happened, not a note they can rewrite.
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
