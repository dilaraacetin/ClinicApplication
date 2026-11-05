-- What a retired employee's account still holds (docs/04 § 3.3, "Korunan kayıtlar").
--
-- Deactivating never deletes anything, and the screen that says so should be
-- able to prove it rather than assert it: it shows the counts. The figures come
-- from one function because they span four tables plus auth.users, which
-- PostgREST cannot reach.
create or replace function public.employee_record_summary(p_profile_id uuid)
returns table (
  appointment_actions int,
  payment_records int,
  session_notes int,
  -- The employment period: from the first sign-in to the day they left.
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
