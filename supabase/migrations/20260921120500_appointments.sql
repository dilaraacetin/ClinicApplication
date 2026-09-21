-- Appointments.
--
-- Overlap prevention lives in the database: two overlapping appointments cannot
-- be written for the same room or the same therapist (docs/01-BACKEND.md § 2).
-- Cancelled appointments are exempt, so a freed-up slot can be rebooked.

create table public.appointments (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics (id) on delete cascade,
  patient_id uuid not null references public.patients (id) on delete restrict,
  therapist_id uuid not null references public.profiles (id) on delete restrict,
  room_id uuid not null references public.rooms (id) on delete restrict,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  status text not null default 'planned'
    check (status in ('planned', 'in_progress', 'completed', 'cancelled', 'no_show')),
  cancelled_reason text,
  -- Series such as "every Tue/Thu at 10:00": the generated appointments share
  -- this id so the whole series can be edited or cancelled at once.
  recurrence_group_id uuid,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint appointments_ends_after_starts check (ends_at > starts_at)
);

create index appointments_clinic_starts_at_idx
  on public.appointments (clinic_id, starts_at);
create index appointments_therapist_starts_at_idx
  on public.appointments (therapist_id, starts_at);
create index appointments_patient_idx on public.appointments (patient_id, starts_at desc);
create index appointments_room_starts_at_idx on public.appointments (room_id, starts_at);
create index appointments_recurrence_idx
  on public.appointments (recurrence_group_id)
  where recurrence_group_id is not null;

-- Same room, overlapping time range -> rejected.
alter table public.appointments
  add constraint appointments_room_no_overlap
  exclude using gist (
    room_id with =,
    tstzrange(starts_at, ends_at) with &&
  )
  where (status <> 'cancelled');

-- Same therapist, overlapping time range -> rejected.
alter table public.appointments
  add constraint appointments_therapist_no_overlap
  exclude using gist (
    therapist_id with =,
    tstzrange(starts_at, ends_at) with &&
  )
  where (status <> 'cancelled');

create trigger appointments_set_updated_at
  before update on public.appointments
  for each row execute function public.set_updated_at();

-- The appointment's patient, therapist and room must belong to the same clinic.
create or replace function public.appointments_check_clinic()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.patients p
    where p.id = new.patient_id and p.clinic_id = new.clinic_id
  ) then
    raise exception 'The patient does not belong to this clinic.';
  end if;

  if not exists (
    select 1 from public.profiles pr
    where pr.id = new.therapist_id and pr.clinic_id = new.clinic_id
  ) then
    raise exception 'The therapist does not belong to this clinic.';
  end if;

  if not exists (
    select 1 from public.rooms r
    where r.id = new.room_id and r.clinic_id = new.clinic_id
  ) then
    raise exception 'The room does not belong to this clinic.';
  end if;

  return new;
end;
$$;

create trigger appointments_check_clinic_trigger
  before insert or update of clinic_id, patient_id, therapist_id, room_id
  on public.appointments
  for each row execute function public.appointments_check_clinic();
