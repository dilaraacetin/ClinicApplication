-- Hold the patients_update policy to what its rationale actually claims.
--
-- The policy says a therapist may update "the clinical fields (diagnosis,
-- initial assessment)" of a patient they can access, but RLS cannot express a
-- column restriction: its WITH CHECK only guarded clinic_id, so a therapist
-- could rewrite any column. Two of those matter:
--   • primary_therapist_id — setting it to themselves converts the time-boxed
--     ±30 day substitute access into permanent ownership of the record;
--   • is_active — a therapist could hide a patient from the whole clinic.
--
-- Column-level enforcement needs a trigger, so the intent is encoded here.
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
