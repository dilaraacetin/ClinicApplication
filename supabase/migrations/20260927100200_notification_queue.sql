-- The queue the sender drains (docs/05 § 2).
--
-- One function rather than a join in the edge function, for one reason: the
-- push text has to come from `notification_types` and nowhere else. Selecting
-- it here means the sender never has both the generic sentence and the
-- detailed body in the same object, so it cannot put the wrong one in a push
-- by accident.
--
-- Note which columns are ABSENT from the result: `title` and `body`. They are
-- the part that carries a patient's name, and the sender has no use for them.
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
  select
    n.id,
    n.recipient_id,
    n.type,
    n.deep_link,
    t.push_title,
    t.push_body,
    coalesce(
      array(
        select d.expo_push_token
        from public.device_tokens d
        join public.profiles p on p.user_id = d.user_id
        where p.id = n.recipient_id
      ),
      array[]::text[]
    )
  from public.notifications n
  join public.notification_types t on t.type = n.type
  where n.pushed_at is null
    -- A backlog from an outage is not worth waking anyone for; the centre
    -- still has every one of them.
    and n.created_at > now() - interval '1 day'
  order by n.created_at
  limit p_limit;
$$;

create or replace function public.mark_notifications_pushed(p_ids uuid[])
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  affected int;
begin
  update public.notifications n
  set pushed_at = now()
  where n.id = any(p_ids) and n.pushed_at is null;

  get diagnostics affected = row_count;
  return affected;
end;
$$;

revoke all on function public.pending_push_notifications(int) from public, authenticated, anon;
revoke all on function public.mark_notifications_pushed(uuid[]) from public, authenticated, anon;

grant execute on function public.pending_push_notifications(int) to service_role;
grant execute on function public.mark_notifications_pushed(uuid[]) to service_role;
