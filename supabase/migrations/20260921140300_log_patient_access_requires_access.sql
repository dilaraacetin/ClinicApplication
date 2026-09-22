-- Make log_patient_access honour the guarantee its own comment gives.
--
-- The function is security definer, so it bypasses RLS on patients. It only
-- checked that the patient belongs to the caller's clinic, which meant a 'read'
-- entry could be written for a patient the caller cannot actually read. The
-- audit log is a KVKK artefact (docs/00-PROJE-GENEL.md § 7.2); an entry in it
-- has to correspond to a real, permitted access.
--
-- The rejection reuses the "Patient not found." message on purpose: telling the
-- caller apart "exists but you may not see it" from "does not exist" would turn
-- this RPC into a patient-enumeration oracle for the clinic.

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
