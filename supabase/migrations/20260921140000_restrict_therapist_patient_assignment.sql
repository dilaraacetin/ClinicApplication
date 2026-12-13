-- Close the self-service access escalation on appointments.
--
-- can_access_patient() grants access through any appointment within ±30 days,
-- so a therapist able to book (or re-point) an appointment for any patient could
-- grant themselves access to that patient's record. A therapist may now book
-- only for patients they can already access; introducing a therapist to a new
-- patient is reception/admin work. The UPDATE check also stops reassignment to
-- another therapist or an unrelated patient.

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
-- access-control event and belongs in the audit trail.
create trigger appointments_audit
  after insert or update or delete on public.appointments
  for each row execute function public.audit_write();
