-- Close the self-service access escalation on appointments.
--
-- can_access_patient() grants a therapist access to any patient they share a
-- non-cancelled appointment with inside a ±30 day window. The original
-- appointments policies only required `therapist_id = <self>` and left
-- patient_id unconstrained beyond clinic membership, so a therapist could book
-- an appointment against ANY patient in the clinic — or re-point one of their
-- existing appointments at one — and thereby grant themselves read access to
-- that patient's diagnosis and every session note. The therapist restriction
-- was therefore advisory rather than enforced.
--
-- A therapist may still book for a patient they already have a relationship
-- with: they are the primary therapist, or reception has already assigned them.
-- Introducing a therapist to a NEW patient stays reception/admin work, which is
-- what docs/02-MOBILE.md § 3.5 describes anyway.
--
-- The same predicate on the UPDATE check also stops a therapist reassigning an
-- appointment to a different therapist or to an unrelated patient.

drop policy appointments_insert on public.appointments;

create policy appointments_insert on public.appointments
  for insert to authenticated
  with check (
    clinic_id = public.current_clinic_id()
    and (
      public.current_profile_role() in ('admin', 'receptionist')
      or (
        therapist_id = public.current_profile_id()
        and public.can_access_patient(patient_id)
      )
    )
  );

drop policy appointments_update on public.appointments;

create policy appointments_update on public.appointments
  for update to authenticated
  using (
    clinic_id = public.current_clinic_id()
    and (
      public.current_profile_role() in ('admin', 'receptionist')
      or therapist_id = public.current_profile_id()
    )
  )
  with check (
    clinic_id = public.current_clinic_id()
    and (
      public.current_profile_role() in ('admin', 'receptionist')
      or (
        therapist_id = public.current_profile_id()
        and public.can_access_patient(patient_id)
      )
    )
  );

-- Appointments decide who may read a patient record, so a change to one is an
-- access-control event and belongs in the audit trail. Without this the
-- escalation step above left no trace: the read was only logged later, when the
-- patient detail screen called log_patient_access.
create trigger appointments_audit
  after insert or update or delete on public.appointments
  for each row execute function public.audit_write();
