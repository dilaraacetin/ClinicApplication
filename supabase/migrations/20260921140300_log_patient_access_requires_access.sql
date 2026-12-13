-- log_patient_access requires can_access_patient().
--
-- The function is security definer and bypasses RLS; the audit log is a KVKK
-- record, so a 'read' entry must correspond to a permitted access. The rejection
-- reuses "Patient not found." on purpose, so the RPC cannot be used to
-- enumerate patients the caller may not see.

create or replace function public.log_patient_access(p_patient_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid;
  actor_clinic uuid;
begin
  actor := public.current_profile_id();
  actor_clinic := public.current_clinic_id();

  if actor is null or actor_clinic is null then
    raise exception 'No active session.';
  end if;

  if not public.can_access_patient(p_patient_id) then
    raise exception 'Patient not found.';
  end if;

  insert into public.audit_logs (clinic_id, actor_id, action, entity, entity_id, meta)
  values (actor_clinic, actor, 'read', 'patients', p_patient_id,
          jsonb_build_object('source', 'patient_detail'));
end;
$$;
