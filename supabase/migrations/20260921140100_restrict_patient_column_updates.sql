-- A therapist may update only the clinical fields of a patient. RLS cannot
-- restrict columns, so a trigger does. Notably it blocks:
--   • primary_therapist_id — would turn ±30 day substitute access into
--     permanent ownership of the record;
--   • is_active — would hide a patient from the whole clinic.
-- Admin and receptionist are unaffected.

create or replace function public.patients_restrict_therapist_columns()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if public.current_profile_role() is distinct from 'therapist' then
    return new;
  end if;

  if new.clinic_id is distinct from old.clinic_id
     or new.full_name is distinct from old.full_name
     or new.phone is distinct from old.phone
     or new.birth_date is distinct from old.birth_date
     or new.primary_therapist_id is distinct from old.primary_therapist_id
     or new.is_active is distinct from old.is_active
  then
    raise exception
      'A therapist may only update a patient''s clinical fields (diagnosis, initial_assessment, notes).';
  end if;

  return new;
end;
$$;

-- Fires before patients_set_updated_at (triggers of the same timing run in name
-- order, and "restrict" sorts before "set").
create trigger patients_restrict_therapist_columns_trigger
  before update on public.patients
  for each row execute function public.patients_restrict_therapist_columns();
