-- Patient number and gender, and a report number for exports.
--
-- The printed report identifies the patient by a clinic-issued number
-- ("2026-0184") and each export carries its own number ("2026-0184-R07").

alter table public.patients
  add column gender text check (gender in ('female', 'male', 'other')),
  -- Sequential per clinic. Assigned by the trigger below; the default keeps it
  -- optional in the generated insert types. 0 means "assign one", and the check
  -- constraint below guarantees it never survives the insert.
  add column patient_number int not null default 0;

-- Assigned by the database so concurrent registrations cannot get the same number.
create or replace function public.patients_assign_number()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- A caller may pin a number; 0 and null both mean "assign the next one".
  if new.patient_number is not null and new.patient_number <> 0 then
    return new;
  end if;

  -- Serialises per clinic; concurrent inserts queue rather than collide.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('patient_number:' || new.clinic_id::text, 0)
  );

  select coalesce(max(p.patient_number), 0) + 1
  into new.patient_number
  from public.patients p
  where p.clinic_id = new.clinic_id;

  return new;
end;
$$;

create trigger patients_assign_number_trigger
  before insert on public.patients
  for each row execute function public.patients_assign_number();

-- Backfill the seeded rows in registration order.
with numbered as (
  select id, row_number() over (partition by clinic_id order by created_at, id) as n
  from public.patients
)
update public.patients p
set patient_number = numbered.n
from numbered
where numbered.id = p.id and p.patient_number = 0;

alter table public.patients
  add constraint patients_number_assigned check (patient_number > 0);

create unique index patients_number_per_clinic on public.patients (clinic_id, patient_number);

-- `2026-0184` — the year the patient was registered plus their number.
create or replace function public.patient_display_no(p_patient_id uuid)
returns text
language sql
stable
set search_path = public, extensions
as $$
  select to_char(p.created_at, 'YYYY') || '-' || lpad(p.patient_number::text, 4, '0')
  from public.patients p
  where p.id = p_patient_id;
$$;

grant execute on function public.patient_display_no(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- The export audit returns the report's own number.
--
-- The count comes from audit_logs, which only an admin can read, so the
-- function computes it. The return type changes, so the old one is dropped.
-- ---------------------------------------------------------------------------
drop function if exists public.log_patient_export(uuid, boolean);

create function public.log_patient_export(
  p_patient_id uuid,
  p_include_financials boolean
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid;
  actor_clinic uuid;
  actor_role text;
  sequence_no int;
begin
  actor := public.current_profile_id();
  actor_clinic := public.current_clinic_id();
  actor_role := public.current_profile_role();

  if actor is null or actor_clinic is null then
    raise exception 'Oturum bulunamadı.';
  end if;

  -- Reception does not export patient histories.
  if actor_role not in ('admin', 'therapist') then
    raise exception 'Bu rol hasta raporu dışa aktaramaz.';
  end if;

  if not public.can_access_patient(p_patient_id) then
    raise exception 'Hasta bulunamadı.';
  end if;

  select count(*) + 1
  into sequence_no
  from public.audit_logs a
  where a.action = 'export' and a.entity = 'patients' and a.entity_id = p_patient_id;

  insert into public.audit_logs (clinic_id, actor_id, action, entity, entity_id, meta)
  values (actor_clinic, actor, 'export', 'patients', p_patient_id,
          jsonb_build_object(
            'source', 'pdf_report',
            'include_financials', p_include_financials,
            'sequence', sequence_no
          ));

  return public.patient_display_no(p_patient_id) || '-R' || lpad(sequence_no::text, 2, '0');
end;
$$;

grant execute on function public.log_patient_export(uuid, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- Clinic contact details for the report letterhead.
--
-- Both optional; without them the header shows the name only.
-- ---------------------------------------------------------------------------
alter table public.clinics
  add column address text,
  add column phone text;
