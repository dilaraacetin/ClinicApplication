-- Patient measurements (docs/03-TIMELINE-PDF.md § 2).
--
-- Weight, height and a pain score are health data like any other clinical
-- field: the same RLS, the same audit trail, the same at-rest protection.

create table public.patient_measurements (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics (id) on delete cascade,
  patient_id uuid not null references public.patients (id) on delete cascade,
  recorded_by uuid references public.profiles (id) on delete set null,
  measured_at timestamptz not null default now(),
  -- Deliberately a check rather than an enum: a clinic adding "circumference"
  -- later should be a migration, not a type rebuild.
  kind text not null check (kind in ('weight', 'height', 'pain_score')),
  value numeric(6, 2) not null,
  unit text not null check (unit in ('kg', 'cm', '0-10')),
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index patient_measurements_patient_idx
  on public.patient_measurements (patient_id, measured_at desc);
create index patient_measurements_clinic_idx on public.patient_measurements (clinic_id);

create trigger patient_measurements_set_updated_at
  before update on public.patient_measurements
  for each row execute function public.set_updated_at();

-- The unit has to match the kind, or a chart would plot kilograms against
-- centimetres without noticing.
create or replace function public.patient_measurements_check_unit()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (new.kind = 'weight' and new.unit <> 'kg')
     or (new.kind = 'height' and new.unit <> 'cm')
     or (new.kind = 'pain_score' and new.unit <> '0-10') then
    raise exception 'Ölçüm birimi türüyle uyuşmuyor: % / %', new.kind, new.unit;
  end if;

  if new.kind = 'pain_score' and (new.value < 0 or new.value > 10) then
    raise exception 'Ağrı skoru 0 ile 10 arasında olmalı.';
  end if;

  if new.kind in ('weight', 'height') and new.value <= 0 then
    raise exception 'Ölçüm değeri sıfırdan büyük olmalı.';
  end if;

  return new;
end;
$$;

create trigger patient_measurements_check_unit_trigger
  before insert or update of kind, unit, value on public.patient_measurements
  for each row execute function public.patient_measurements_check_unit();

-- Measurements are patient data, so every write is audited like the rest.
create trigger patient_measurements_audit
  after insert or update or delete on public.patient_measurements
  for each row execute function public.audit_write();

-- ---------------------------------------------------------------------------
-- RLS: readable by anyone who can open the patient, written by the clinical
-- and reception staff who take the measurement.
-- ---------------------------------------------------------------------------
alter table public.patient_measurements enable row level security;

create policy patient_measurements_select on public.patient_measurements
  for select to authenticated
  using (
    clinic_id = public.current_clinic_id()
    and public.can_access_patient(patient_id)
  );

-- A therapist records what they measured; reception records what they weigh at
-- the desk. Both are limited to patients they can already open.
create policy patient_measurements_insert on public.patient_measurements
  for insert to authenticated
  with check (
    clinic_id = public.current_clinic_id()
    and public.current_profile_role() in ('admin', 'therapist', 'receptionist')
    and public.can_access_patient(patient_id)
  );

-- A mistyped weight should be correctable, but only by whoever entered it.
create policy patient_measurements_update on public.patient_measurements
  for update to authenticated
  using (
    clinic_id = public.current_clinic_id()
    and (public.is_admin() or recorded_by = public.current_profile_id())
  )
  with check (clinic_id = public.current_clinic_id());

create policy patient_measurements_delete on public.patient_measurements
  for delete to authenticated
  using (
    clinic_id = public.current_clinic_id()
    and (public.is_admin() or recorded_by = public.current_profile_id())
  );
