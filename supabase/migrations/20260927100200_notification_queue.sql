-- The queue the sender drains.
--
-- Push text comes only from `notification_types`. The result deliberately
-- omits `title` and `body` (which may carry a patient's name), so the sender
-- cannot put them in a push by mistake.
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
    -- A backlog older than a day is not pushed; it stays in the in-app centre.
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
