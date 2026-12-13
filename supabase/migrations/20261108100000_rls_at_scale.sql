-- ===========================================================================
-- RLS performance at clinic scale. The rules are unchanged; only where they
-- are evaluated moves:
--   1. session helpers run once per query instead of once per row;
--   2. the per-row can_access_patient() becomes one set of ids;
--   3. payments rely on the package's own policy;
--   4. patient_balances aggregates payments once instead of per patient.
--
-- supabase/tests/benchmark/bench_rls.py checksums the row ids each role can
-- see in every table; `compare` fails if any visibility changes.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1 & 2 · `(select f())` is an InitPlan: Postgres runs it once before the scan.
-- Written bare, f() runs for every row examined.
--
-- can_access_patient(id) depends on the row, so it cannot be hoisted; instead
-- accessible_patient_ids() returns the caller's patients once and policies test
-- membership. Same three rules as can_access_patient, which stays for RPCs.
-- ---------------------------------------------------------------------------
create or replace function public.accessible_patient_ids()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select p.id
  from public.patients p
  where p.clinic_id = (select public.current_clinic_id())
    and (
      (select public.current_profile_role()) in ('admin', 'receptionist')
      or p.primary_therapist_id = (select public.current_profile_id())
      or exists (
        select 1
        from public.appointments a
        where a.patient_id = p.id
          and a.therapist_id = (select public.current_profile_id())
          and a.status <> 'cancelled'
          and a.starts_at between now() - interval '30 days'
                              and now() + interval '30 days'
      )
    );
$$;

comment on function public.accessible_patient_ids() is
  'Every patient the current caller may read, as a set. The policies test '
  'membership of this instead of calling can_access_patient() once per row. '
  'Same three rules as can_access_patient, which remains for callers asking '
  'about a single patient.';

-- Session-scoped: an unauthenticated caller has no clinic and gets nothing.
grant execute on function public.accessible_patient_ids() to authenticated;

-- Avoids a patients scan when finding a therapist's own patients.
create index if not exists patients_primary_therapist_idx
  on public.patients (primary_therapist_id)
  where is_active;

-- ---------------------------------------------------------------------------
-- appointments
-- ---------------------------------------------------------------------------
alter policy appointments_select on public.appointments
  using (
    clinic_id = (select public.current_clinic_id())
    and (
      (select public.current_profile_role()) in ('admin', 'receptionist')
      or therapist_id = (select public.current_profile_id())
    )
  );

alter policy appointments_insert on public.appointments
  with check (
    clinic_id = (select public.current_clinic_id())
    and (
      (select public.current_profile_role()) in ('admin', 'receptionist')
      or (
        therapist_id = (select public.current_profile_id())
        and patient_id in (select public.accessible_patient_ids())
      )
    )
  );

alter policy appointments_update on public.appointments
  using (
    clinic_id = (select public.current_clinic_id())
    and (
      (select public.current_profile_role()) in ('admin', 'receptionist')
      or therapist_id = (select public.current_profile_id())
    )
  )
  with check (
    clinic_id = (select public.current_clinic_id())
    and (
      (select public.current_profile_role()) in ('admin', 'receptionist')
      or (
        therapist_id = (select public.current_profile_id())
        and patient_id in (select public.accessible_patient_ids())
      )
    )
  );

alter policy appointments_delete on public.appointments
  using (clinic_id = (select public.current_clinic_id()) and (select public.is_admin()));

-- ---------------------------------------------------------------------------
-- patients
-- ---------------------------------------------------------------------------
alter policy patients_select on public.patients
  using (
    clinic_id = (select public.current_clinic_id())
    and (
      (select public.current_profile_role()) in ('admin', 'receptionist')
      or id in (select public.accessible_patient_ids())
    )
  );

alter policy patients_insert on public.patients
  with check (
    clinic_id = (select public.current_clinic_id())
    and (select public.current_profile_role()) in ('admin', 'receptionist')
  );

alter policy patients_update on public.patients
  using (
    clinic_id = (select public.current_clinic_id())
    and (
      (select public.current_profile_role()) in ('admin', 'receptionist')
      or id in (select public.accessible_patient_ids())
    )
  )
  with check (clinic_id = (select public.current_clinic_id()));

alter policy patients_delete on public.patients
  using (clinic_id = (select public.current_clinic_id()) and (select public.is_admin()));

-- ---------------------------------------------------------------------------
-- patient_packages
-- ---------------------------------------------------------------------------
alter policy patient_packages_select on public.patient_packages
  using (
    clinic_id = (select public.current_clinic_id())
    and patient_id in (select public.accessible_patient_ids())
  );

alter policy patient_packages_write on public.patient_packages
  using (
    clinic_id = (select public.current_clinic_id())
    and (select public.current_profile_role()) in ('admin', 'receptionist')
  )
  with check (
    clinic_id = (select public.current_clinic_id())
    and (select public.current_profile_role()) in ('admin', 'receptionist')
  );

-- ---------------------------------------------------------------------------
-- 3 · payments
--
-- A payment is visible exactly when its package is. Selecting from
-- patient_packages applies that table's policy once, as a hashed set of
-- package ids, instead of a per-row EXISTS.
-- ---------------------------------------------------------------------------
alter policy payments_select on public.payments
  using (
    clinic_id = (select public.current_clinic_id())
    and patient_package_id in (select pp.id from public.patient_packages pp)
  );

alter policy payments_write on public.payments
  using (
    clinic_id = (select public.current_clinic_id())
    and (select public.current_profile_role()) in ('admin', 'receptionist')
  )
  with check (
    clinic_id = (select public.current_clinic_id())
    and (select public.current_profile_role()) in ('admin', 'receptionist')
  );

-- ---------------------------------------------------------------------------
-- session_notes
-- ---------------------------------------------------------------------------
alter policy session_notes_select on public.session_notes
  using (
    clinic_id = (select public.current_clinic_id())
    and (
      (select public.current_profile_role()) in ('admin', 'receptionist')
      or author_id = (select public.current_profile_id())
      or patient_id in (select public.accessible_patient_ids())
    )
  );

alter policy session_notes_insert on public.session_notes
  with check (
    clinic_id = (select public.current_clinic_id())
    and (select public.current_profile_role()) in ('admin', 'therapist')
    and author_id = (select public.current_profile_id())
    and patient_id in (select public.accessible_patient_ids())
  );

alter policy session_notes_update on public.session_notes
  using (
    clinic_id = (select public.current_clinic_id())
    and author_id = (select public.current_profile_id())
    and status = 'draft'
  )
  with check (
    clinic_id = (select public.current_clinic_id())
    and author_id = (select public.current_profile_id())
  );

alter policy session_notes_delete on public.session_notes
  using (
    clinic_id = (select public.current_clinic_id())
    and author_id = (select public.current_profile_id())
    and status = 'draft'
  );

-- ---------------------------------------------------------------------------
-- note_amendments
--
-- An amendment is visible when its note is, through session_notes' own policy.
-- ---------------------------------------------------------------------------
alter policy note_amendments_select on public.note_amendments
  using (
    clinic_id = (select public.current_clinic_id())
    and session_note_id in (select sn.id from public.session_notes sn)
  );

alter policy note_amendments_insert on public.note_amendments
  with check (
    clinic_id = (select public.current_clinic_id())
    and (select public.current_profile_role()) in ('admin', 'therapist')
    and author_id = (select public.current_profile_id())
  );

-- ---------------------------------------------------------------------------
-- patient_measurements
-- ---------------------------------------------------------------------------
alter policy patient_measurements_select on public.patient_measurements
  using (
    clinic_id = (select public.current_clinic_id())
    and patient_id in (select public.accessible_patient_ids())
  );

alter policy patient_measurements_insert on public.patient_measurements
  with check (
    clinic_id = (select public.current_clinic_id())
    and (select public.current_profile_role()) in ('admin', 'therapist', 'receptionist')
    and patient_id in (select public.accessible_patient_ids())
  );

alter policy patient_measurements_update on public.patient_measurements
  using (
    clinic_id = (select public.current_clinic_id())
    and (
      (select public.is_admin())
      or recorded_by = (select public.current_profile_id())
    )
  )
  with check (clinic_id = (select public.current_clinic_id()));

alter policy patient_measurements_delete on public.patient_measurements
  using (
    clinic_id = (select public.current_clinic_id())
    and (
      (select public.is_admin())
      or recorded_by = (select public.current_profile_id())
    )
  );

-- ---------------------------------------------------------------------------
-- Clinic, floors, rooms and package definitions
-- ---------------------------------------------------------------------------
alter policy clinics_select on public.clinics
  using (id = (select public.current_clinic_id()));

alter policy clinics_update on public.clinics
  using (id = (select public.current_clinic_id()) and (select public.is_admin()))
  with check (id = (select public.current_clinic_id()));

alter policy floors_select on public.floors
  using (clinic_id = (select public.current_clinic_id()));

alter policy floors_write on public.floors
  using (clinic_id = (select public.current_clinic_id()) and (select public.is_admin()))
  with check (clinic_id = (select public.current_clinic_id()) and (select public.is_admin()));

alter policy rooms_select on public.rooms
  using (clinic_id = (select public.current_clinic_id()));

alter policy rooms_write on public.rooms
  using (clinic_id = (select public.current_clinic_id()) and (select public.is_admin()))
  with check (clinic_id = (select public.current_clinic_id()) and (select public.is_admin()));

alter policy package_definitions_select on public.package_definitions
  using (clinic_id = (select public.current_clinic_id()));

alter policy package_definitions_write on public.package_definitions
  using (clinic_id = (select public.current_clinic_id()) and (select public.is_admin()))
  with check (clinic_id = (select public.current_clinic_id()) and (select public.is_admin()));

-- ---------------------------------------------------------------------------
-- Staff, schedules and overtime
-- ---------------------------------------------------------------------------
alter policy profiles_select on public.profiles
  using (clinic_id = (select public.current_clinic_id()));

alter policy profiles_insert on public.profiles
  with check (clinic_id = (select public.current_clinic_id()) and (select public.is_admin()));

alter policy profiles_update on public.profiles
  using (clinic_id = (select public.current_clinic_id()) and (select public.is_admin()))
  with check (clinic_id = (select public.current_clinic_id()));

alter policy work_schedules_select on public.work_schedules
  using (
    clinic_id = (select public.current_clinic_id())
    and (
      (select public.is_admin())
      or therapist_id = (select public.current_profile_id())
    )
  );

alter policy work_schedules_write on public.work_schedules
  using (clinic_id = (select public.current_clinic_id()) and (select public.is_admin()))
  with check (clinic_id = (select public.current_clinic_id()) and (select public.is_admin()));

alter policy overtime_records_select on public.overtime_records
  using (
    clinic_id = (select public.current_clinic_id())
    and (
      (select public.is_admin())
      or therapist_id = (select public.current_profile_id())
    )
  );

alter policy overtime_records_write on public.overtime_records
  using (clinic_id = (select public.current_clinic_id()) and (select public.is_admin()))
  with check (clinic_id = (select public.current_clinic_id()) and (select public.is_admin()));

-- ---------------------------------------------------------------------------
-- Notifications and the trails
-- ---------------------------------------------------------------------------
alter policy notifications_select on public.notifications
  using (recipient_id = (select public.current_profile_id()));

alter policy notifications_update on public.notifications
  using (recipient_id = (select public.current_profile_id()))
  with check (recipient_id = (select public.current_profile_id()));

alter policy notification_preferences_all on public.notification_preferences
  using (profile_id = (select public.current_profile_id()))
  with check (profile_id = (select public.current_profile_id()));

alter policy audit_logs_select on public.audit_logs
  using (clinic_id = (select public.current_clinic_id()) and (select public.is_admin()));

alter policy sms_logs_select on public.sms_logs
  using (clinic_id = (select public.current_clinic_id()) and (select public.is_admin()));

-- ---------------------------------------------------------------------------
-- 4 · patient_balances
--
-- Payments are pre-aggregated once and joined, rather than totalled by a
-- correlated subquery per patient. `paid.amount` is in the GROUP BY because
-- Postgres cannot infer the subquery yields one row per patient.
-- security_invoker: each role aggregates only the payments it may see.
-- ---------------------------------------------------------------------------
create or replace view public.patient_balances
with (security_invoker = true) as
  select
    p.id as patient_id,
    p.clinic_id,
    coalesce(sum(pp.total_sessions) filter (where pp.status = 'active'), 0)::int
      as total_sessions,
    coalesce(sum(pp.used_sessions) filter (where pp.status = 'active'), 0)::int
      as used_sessions,
    coalesce(sum(pp.total_sessions - pp.used_sessions) filter (where pp.status = 'active'), 0)::int
      as remaining_sessions,
    coalesce(sum(pp.price) filter (where pp.status <> 'cancelled'), 0)
      - coalesce(paid.amount, 0) as balance_due
  from public.patients p
  left join public.patient_packages pp on pp.patient_id = p.id
  left join (
    select pp2.patient_id, sum(pay.amount) as amount
    from public.payments pay
    join public.patient_packages pp2 on pp2.id = pay.patient_package_id
    where pp2.status <> 'cancelled'
    group by pp2.patient_id
  ) paid on paid.patient_id = p.id
  group by p.id, p.clinic_id, paid.amount;
