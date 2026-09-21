-- Patients. `diagnosis` is a sensitive field: access is bounded by RLS, every
-- read and write is recorded in audit_logs, and it is never written to the
-- application logs.

create table public.patients (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics (id) on delete cascade,
  full_name text not null,
  phone text,
  birth_date date,
  -- Sensitive field.
  diagnosis text,
  primary_therapist_id uuid references public.profiles (id) on delete set null,
  -- The initial assessment form shown on the Assessment tab.
  initial_assessment jsonb,
  notes text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index patients_clinic_id_idx on public.patients (clinic_id) where is_active;
create index patients_primary_therapist_idx on public.patients (primary_therapist_id);

-- Trigram indexes backing the "Ad, telefon veya tanı ile ara" search on the Patients screen.
create index patients_full_name_trgm_idx
  on public.patients using gin (full_name extensions.gin_trgm_ops);
create index patients_phone_trgm_idx
  on public.patients using gin (phone extensions.gin_trgm_ops);
create index patients_diagnosis_trgm_idx
  on public.patients using gin (diagnosis extensions.gin_trgm_ops);

create trigger patients_set_updated_at
  before update on public.patients
  for each row execute function public.set_updated_at();
