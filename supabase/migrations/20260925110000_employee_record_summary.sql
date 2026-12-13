-- What a retired employee's account still holds, shown as counts on the
-- employee screen. One function because the figures span several tables plus
-- auth.users, which PostgREST cannot reach.
create or replace function public.employee_record_summary(p_profile_id uuid)
returns table (
  appointment_actions int,
  payment_records int,
  session_notes int,
  -- Employment period: from activation to deactivation.
  started_at timestamptz,
  ended_at timestamptz,
  last_sign_in_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    (select count(*)::int
     from public.appointments a
     where a.therapist_id = p.id or a.created_by = p.id),
    (select count(*)::int from public.payments pay where pay.received_by = p.id),
    (select count(*)::int from public.session_notes n where n.author_id = p.id),
    coalesce(p.activated_at, p.created_at),
    p.deactivated_at,
    u.last_sign_in_at
  from public.profiles p
  join auth.users u on u.id = p.user_id
  where p.id = p_profile_id
    and p.clinic_id = public.current_clinic_id()
    and public.is_admin();
$$;

grant execute on function public.employee_record_summary(uuid) to authenticated;
