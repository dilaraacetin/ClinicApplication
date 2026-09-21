-- RLS policies (docs/01-BACKEND.md § 3).
--
-- Ground rule: RLS is ON for every table and every row must satisfy
-- `clinic_id = current_clinic_id()`. Role separation sits on top of that.
-- Access control is not a matter of hiding UI; it is enforced here.
--
-- Policies are written out one per operation (select/insert/update/delete) so
-- each one's rationale can be read on its own.

-- The anon role has no business with any table; everything is scoped to a signed-in user.
revoke all on all tables in schema public from anon;

-- ---------------------------------------------------------------------------
-- Which patients a therapist may access
--
-- A therapist sees their own primary patients. They also gain access when
-- standing in for a colleague: when there is a non-cancelled appointment
-- between them and the patient within a nearby window (last 30 days / next 30
-- days). The window leaves reasonable room to prepare before a session and to
-- write notes or amendments afterwards, without granting open-ended access.
-- ---------------------------------------------------------------------------

create or replace function public.can_access_patient(p_patient_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.patients p
    where p.id = p_patient_id
      and p.clinic_id = public.current_clinic_id()
      and (
        public.current_profile_role() in ('admin', 'receptionist')
        or p.primary_therapist_id = public.current_profile_id()
        or exists (
          select 1
          from public.appointments a
          where a.patient_id = p.id
            and a.therapist_id = public.current_profile_id()
            and a.status <> 'cancelled'
            and a.starts_at between now() - interval '30 days'
                               and now() + interval '30 days'
        )
      )
  );
$$;

-- ---------------------------------------------------------------------------
-- clinics
-- ---------------------------------------------------------------------------
alter table public.clinics enable row level security;

-- Everyone sees only their own clinic.
create policy clinics_select on public.clinics
  for select to authenticated
  using (id = public.current_clinic_id());

-- Clinic name and time zone are admin settings.
create policy clinics_update on public.clinics
  for update to authenticated
  using (id = public.current_clinic_id() and public.is_admin())
  with check (id = public.current_clinic_id());

-- ---------------------------------------------------------------------------
-- profiles
-- ---------------------------------------------------------------------------
alter table public.profiles enable row level security;

-- All roles read the clinic's profiles: the calendar legend, appointment
-- assignment and note signatures all need therapist names. The readable columns
-- are only name, title and role anyway.
create policy profiles_select on public.profiles
  for select to authenticated
  using (clinic_id = public.current_clinic_id());

-- Adding or removing users and changing roles is admin-only.
create policy profiles_insert on public.profiles
  for insert to authenticated
  with check (clinic_id = public.current_clinic_id() and public.is_admin());

create policy profiles_update on public.profiles
  for update to authenticated
  using (clinic_id = public.current_clinic_id() and public.is_admin())
  with check (clinic_id = public.current_clinic_id());

-- ---------------------------------------------------------------------------
-- floors / rooms
-- ---------------------------------------------------------------------------
alter table public.floors enable row level security;
alter table public.rooms enable row level security;

-- Floors and rooms are readable by every role (calendar columns, room status)
-- but editable only by an admin (Settings > Floors and rooms).
create policy floors_select on public.floors
  for select to authenticated
  using (clinic_id = public.current_clinic_id());

create policy floors_write on public.floors
  for all to authenticated
  using (clinic_id = public.current_clinic_id() and public.is_admin())
  with check (clinic_id = public.current_clinic_id() and public.is_admin());

create policy rooms_select on public.rooms
  for select to authenticated
  using (clinic_id = public.current_clinic_id());

create policy rooms_write on public.rooms
  for all to authenticated
  using (clinic_id = public.current_clinic_id() and public.is_admin())
  with check (clinic_id = public.current_clinic_id() and public.is_admin());

-- ---------------------------------------------------------------------------
-- package_definitions
-- ---------------------------------------------------------------------------
alter table public.package_definitions enable row level security;

-- Definitions are set by an admin, but the receptionist selling a package and
-- the screens showing remaining sessions both need to read them.
create policy package_definitions_select on public.package_definitions
  for select to authenticated
  using (clinic_id = public.current_clinic_id());

create policy package_definitions_write on public.package_definitions
  for all to authenticated
  using (clinic_id = public.current_clinic_id() and public.is_admin())
  with check (clinic_id = public.current_clinic_id() and public.is_admin());

-- ---------------------------------------------------------------------------
-- patients
-- ---------------------------------------------------------------------------
alter table public.patients enable row level security;

-- Admin and receptionist see every patient in the clinic; a therapist sees only
-- their own patients and those they are standing in for.
create policy patients_select on public.patients
  for select to authenticated
  using (
    clinic_id = public.current_clinic_id()
    and (
      public.current_profile_role() in ('admin', 'receptionist')
      or public.can_access_patient(id)
    )
  );

-- New patient records are created by an admin or the receptionist.
create policy patients_insert on public.patients
  for insert to authenticated
  with check (
    clinic_id = public.current_clinic_id()
    and public.current_profile_role() in ('admin', 'receptionist')
  );

-- A therapist may update the clinical fields (diagnosis, initial assessment) of
-- a patient they can access, but cannot move the patient to another clinic.
create policy patients_update on public.patients
  for update to authenticated
  using (
    clinic_id = public.current_clinic_id()
    and (
      public.current_profile_role() in ('admin', 'receptionist')
      or public.can_access_patient(id)
    )
  )
  with check (clinic_id = public.current_clinic_id());

-- Patient records are not deleted, they are set is_active = false. Deletion is
-- still left to the admin for cleaning up mistaken records.
create policy patients_delete on public.patients
  for delete to authenticated
  using (clinic_id = public.current_clinic_id() and public.is_admin());

-- ---------------------------------------------------------------------------
-- patient_packages / payments
--
-- DECISION NOTE (docs/01-BACKEND.md § 3): price and payment information is not
-- hidden from the therapist role. A therapist only reads the package records of
-- patients they can access, which is required to render the "4/10 sessions left"
-- badge. If hiding prices becomes a requirement, a column-masking view can be
-- added in a later release; no schema change is needed.
-- ---------------------------------------------------------------------------
alter table public.patient_packages enable row level security;
alter table public.payments enable row level security;

create policy patient_packages_select on public.patient_packages
  for select to authenticated
  using (
    clinic_id = public.current_clinic_id()
    and public.can_access_patient(patient_id)
  );

-- Selling and cancelling packages is a commercial operation: admin and receptionist.
create policy patient_packages_write on public.patient_packages
  for all to authenticated
  using (
    clinic_id = public.current_clinic_id()
    and public.current_profile_role() in ('admin', 'receptionist')
  )
  with check (
    clinic_id = public.current_clinic_id()
    and public.current_profile_role() in ('admin', 'receptionist')
  );

create policy payments_select on public.payments
  for select to authenticated
  using (
    clinic_id = public.current_clinic_id()
    and exists (
      select 1 from public.patient_packages pp
      where pp.id = patient_package_id
        and public.can_access_patient(pp.patient_id)
    )
  );

create policy payments_write on public.payments
  for all to authenticated
  using (
    clinic_id = public.current_clinic_id()
    and public.current_profile_role() in ('admin', 'receptionist')
  )
  with check (
    clinic_id = public.current_clinic_id()
    and public.current_profile_role() in ('admin', 'receptionist')
  );

-- ---------------------------------------------------------------------------
-- appointments
-- ---------------------------------------------------------------------------
alter table public.appointments enable row level security;

-- A therapist sees only their own schedule (docs/00-PROJE-GENEL.md § 3):
-- other therapists' appointments are invisible to them in the calendar.
create policy appointments_select on public.appointments
  for select to authenticated
  using (
    clinic_id = public.current_clinic_id()
    and (
      public.current_profile_role() in ('admin', 'receptionist')
      or therapist_id = public.current_profile_id()
    )
  );

-- Booking is reception work; a therapist may still book on their own behalf.
create policy appointments_insert on public.appointments
  for insert to authenticated
  with check (
    clinic_id = public.current_clinic_id()
    and (
      public.current_profile_role() in ('admin', 'receptionist')
      or therapist_id = public.current_profile_id()
    )
  );

-- A therapist may change the status of their own appointment (start session, cancel).
create policy appointments_update on public.appointments
  for update to authenticated
  using (
    clinic_id = public.current_clinic_id()
    and (
      public.current_profile_role() in ('admin', 'receptionist')
      or therapist_id = public.current_profile_id()
    )
  )
  with check (clinic_id = public.current_clinic_id());

-- Appointments are not deleted, they are set to 'cancelled' (a cancellation must
-- stay visible in the calendar). Cleaning up mistaken records is admin-only.
create policy appointments_delete on public.appointments
  for delete to authenticated
  using (clinic_id = public.current_clinic_id() and public.is_admin());

-- ---------------------------------------------------------------------------
-- session_notes
-- ---------------------------------------------------------------------------
alter table public.session_notes enable row level security;

-- The receptionist sees the clinical content of session notes (docs § 3);
-- a therapist sees their own notes and those of patients they can access.
create policy session_notes_select on public.session_notes
  for select to authenticated
  using (
    clinic_id = public.current_clinic_id()
    and (
      public.current_profile_role() in ('admin', 'receptionist')
      or author_id = public.current_profile_id()
      or public.can_access_patient(patient_id)
    )
  );

-- Only a therapist (or admin) writes a note, and only in their own name.
-- The receptionist cannot write notes.
create policy session_notes_insert on public.session_notes
  for insert to authenticated
  with check (
    clinic_id = public.current_clinic_id()
    and public.current_profile_role() in ('admin', 'therapist')
    and author_id = public.current_profile_id()
    and public.can_access_patient(patient_id)
  );

-- Only one's own draft may be edited. The immutability of a final note is
-- additionally guaranteed by the session_notes_block_final_update trigger.
create policy session_notes_update on public.session_notes
  for update to authenticated
  using (
    clinic_id = public.current_clinic_id()
    and author_id = public.current_profile_id()
    and status = 'draft'
  )
  with check (
    clinic_id = public.current_clinic_id()
    and author_id = public.current_profile_id()
  );

create policy session_notes_delete on public.session_notes
  for delete to authenticated
  using (
    clinic_id = public.current_clinic_id()
    and author_id = public.current_profile_id()
    and status = 'draft'
  );

-- ---------------------------------------------------------------------------
-- note_amendments
-- ---------------------------------------------------------------------------
alter table public.note_amendments enable row level security;

-- An amendment is visible to anyone who can see the note it belongs to.
create policy note_amendments_select on public.note_amendments
  for select to authenticated
  using (
    clinic_id = public.current_clinic_id()
    and exists (
      select 1 from public.session_notes sn where sn.id = session_note_id
    )
  );

-- The roles that may write notes add amendments in their own name. Amendments are not deletable either.
create policy note_amendments_insert on public.note_amendments
  for insert to authenticated
  with check (
    clinic_id = public.current_clinic_id()
    and public.current_profile_role() in ('admin', 'therapist')
    and author_id = public.current_profile_id()
  );

-- ---------------------------------------------------------------------------
-- work_schedules / overtime_records
--
-- The receptionist cannot see the overtime module at all: there is no policy for
-- that role on these tables, so no row is ever returned.
-- ---------------------------------------------------------------------------
alter table public.work_schedules enable row level security;
alter table public.overtime_records enable row level security;

create policy work_schedules_select on public.work_schedules
  for select to authenticated
  using (
    clinic_id = public.current_clinic_id()
    and (public.is_admin() or therapist_id = public.current_profile_id())
  );

-- Only an admin edits work schedules.
create policy work_schedules_write on public.work_schedules
  for all to authenticated
  using (clinic_id = public.current_clinic_id() and public.is_admin())
  with check (clinic_id = public.current_clinic_id() and public.is_admin());

-- A therapist reads only their own overtime records and cannot touch the
-- approval columns (there is no UPDATE policy, and a trigger blocks it too).
create policy overtime_records_select on public.overtime_records
  for select to authenticated
  using (
    clinic_id = public.current_clinic_id()
    and (public.is_admin() or therapist_id = public.current_profile_id())
  );

-- Approval, rejection and manual overtime entry are admin-only.
create policy overtime_records_write on public.overtime_records
  for all to authenticated
  using (clinic_id = public.current_clinic_id() and public.is_admin())
  with check (clinic_id = public.current_clinic_id() and public.is_admin());

-- ---------------------------------------------------------------------------
-- audit_logs
-- ---------------------------------------------------------------------------
alter table public.audit_logs enable row level security;

-- Admin-only read. There is deliberately NO insert policy: rows are written
-- exclusively by `security definer` triggers and the log_patient_access RPC, so
-- a client cannot write a log entry directly and forged records are impossible.
-- There is no update/delete policy either, and the privileges are revoked too.
create policy audit_logs_select on public.audit_logs
  for select to authenticated
  using (clinic_id = public.current_clinic_id() and public.is_admin());
