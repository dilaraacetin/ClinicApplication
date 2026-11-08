-- ===========================================================================
-- Finding B2 from docs/test-raporu-2026-10-02.md
--
-- The access rules were right and ran in the wrong place. A policy that calls
-- current_clinic_id() unwrapped is re-evaluated for every row Postgres
-- considers, so the cost of checking who you are was multiplied by the size of
-- the clinic. 42 of 45 policies did this.
--
-- Measured on a generated two-year clinic (2.000 patients, 21.000
-- appointments, 9.343 notes, 5.404 payments, 57.208 audit rows) with
-- supabase/tests/benchmark/bench_rls.py, before this migration:
--
--   therapist  revenue summary   5.074 ms      admin  742 ms
--   therapist  day summary       1.632 ms      admin  428 ms
--   therapist  patient balances  1.250 ms      admin  257 ms
--
-- The therapist is worst off because their policies also call
-- can_access_patient() per row, and that function runs a subquery of its own.
-- The numbers match the report closely enough to treat its measurement as
-- independently confirmed.
--
-- Four changes, in increasing order of how much thought they need:
--   1. wrap the helpers so they run once per query;
--   2. turn the per-row can_access_patient() into one set of ids;
--   3. let payments lean on the package's own policy;
--   4. stop patient_balances correlating a subquery per patient.
--
-- NOTHING here changes who may read what. That is not a hope: bench_rls.py
-- records a checksum of every row id each role can see in every table, and
-- `compare` fails if a single one moves.
--
-- The report also suggested narrowing the day summary's balance computation to
-- "only the patients needed". That one does not apply — the summary counts how
-- many patients in the clinic are running out of sessions and what the clinic
-- is owed in total, so every patient IS needed. It gets faster here because
-- the view underneath it does.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1 & 2 · the helpers, and the set that replaces the per-row call
--
-- `(select f())` is not a style preference. An expression with no Var in it is
-- an InitPlan: Postgres runs it once, before the scan, and substitutes the
-- answer. Written bare, f() is a function call inside the row filter and runs
-- again for every row examined.
--
-- can_access_patient(id) cannot be wrapped that way, because it takes the
-- row's own id and so genuinely depends on the row. The fix is to invert it:
-- ask once which patients the caller may touch, then test membership.
-- accessible_patient_ids() is the same three rules in the same order as
-- can_access_patient, which stays for the RPCs that ask about one patient.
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
  'membership of this instead of calling can_access_patient() once per row '
  '(finding B2). Same three rules as can_access_patient, which remains for '
  'callers asking about a single patient.';

-- Session-scoped like the other readers: an unauthenticated caller has no
-- clinic, so this returns nothing to one.
grant execute on function public.accessible_patient_ids() to authenticated;

-- An index for the membership test's own subquery. Without it, every call
-- scans patients to find the therapist's own.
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
-- The old policy ran an EXISTS against patient_packages for every payment row,
-- and that EXISTS called can_access_patient inside it — a subquery per row,
-- each running a subquery of its own. The report measured the result: a
-- therapist reading patient_balances evaluated the check 13.498 times.
--
-- A payment is visible exactly when its package is, and patient_packages has
-- its own policy saying so. Referring to the table lets Postgres resolve that
-- policy once into a hashed set of package ids. The rule is unchanged; it is
-- simply stated once instead of being recomputed per row.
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
-- The EXISTS stays: an amendment is visible when its note is, and that is
-- session_notes' own policy talking. Only the clinic check needed wrapping.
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
-- The clinic's own furniture: one check each, now hoisted out of the scan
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
-- The balance column ended in a correlated subquery: for each patient, go and
-- total that patient's payments. One patient is nothing; a clinic-wide screen
-- is one scan of the payments table per patient, and EXPLAIN showed the
-- subquery running with loops equal to the row count. The report attributed
-- 4,4 of 5,1 seconds to it.
--
-- Pre-aggregating payments once and joining costs a single pass. `paid` is in
-- the GROUP BY because Postgres will not infer that a subquery joined on p.id
-- yields one row per patient, and min()/max() around it would only hide that.
--
-- The view stays security_invoker, so each role still aggregates exactly the
-- payments its own policy lets it see.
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
