-- Session notes (SOAP) and amendments.
--
-- Health-record integrity: a `final` note can neither be updated nor deleted
-- (docs/00-PROJE-GENEL.md § 6). Corrections are written as an amendment in
-- note_amendments.

create table public.session_notes (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics (id) on delete cascade,
  -- An appointment has at most one note; this constraint is also what prevents
  -- a package from being decremented twice.
  appointment_id uuid not null unique references public.appointments (id) on delete restrict,
  patient_id uuid not null references public.patients (id) on delete restrict,
  author_id uuid not null references public.profiles (id) on delete restrict,
  -- SOAP
  subjective text,
  objective text,
  assessment text,
  plan text,
  -- True when the author is not the patient's primary therapist, which drives
  -- the "yerine bakan terapist" label. Computed by a trigger; the value sent by
  -- the client is not trusted.
  is_substitute boolean not null default false,
  status text not null default 'draft' check (status in ('draft', 'final')),
  finalized_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index session_notes_patient_idx on public.session_notes (patient_id, created_at desc);
create index session_notes_author_idx on public.session_notes (author_id);
create index session_notes_clinic_idx on public.session_notes (clinic_id);

create trigger session_notes_set_updated_at
  before update on public.session_notes
  for each row execute function public.set_updated_at();

create table public.note_amendments (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics (id) on delete cascade,
  session_note_id uuid not null references public.session_notes (id) on delete restrict,
  author_id uuid not null references public.profiles (id) on delete restrict,
  content text not null,
  created_at timestamptz not null default now()
);

create index note_amendments_note_idx on public.note_amendments (session_note_id, created_at);

-- ---------------------------------------------------------------------------
-- Rules enforced on notes
-- ---------------------------------------------------------------------------

-- The server decides `is_substitute`: true when the author is not the patient's primary therapist.
create or replace function public.session_notes_set_substitute()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  primary_therapist uuid;
begin
  select p.primary_therapist_id into primary_therapist
  from public.patients p
  where p.id = new.patient_id;

  new.is_substitute :=
    primary_therapist is not null and primary_therapist <> new.author_id;

  return new;
end;
$$;

create trigger session_notes_set_substitute_trigger
  before insert or update of author_id, patient_id on public.session_notes
  for each row execute function public.session_notes_set_substitute();

-- A final note is immutable. Moving from draft to final is allowed; once final,
-- no column may be updated.
create or replace function public.session_notes_block_final_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- An unsaved draft may be deleted; a final note is a health record and can be
  -- neither deleted nor modified.
  if old.status = 'final' then
    if tg_op = 'DELETE' then
      raise exception 'A final session note cannot be deleted. Add an amendment (note_amendments) instead.';
    end if;
    raise exception 'A final session note cannot be edited. Add an amendment (note_amendments) instead.';
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;

  return new;
end;
$$;

create trigger session_notes_block_final_update_trigger
  before update or delete on public.session_notes
  for each row execute function public.session_notes_block_final_update();

-- When a note is finalised the appointment is completed and a session is
-- decremented from the package. A second decrement is impossible: appointment_id
-- is unique and this block only runs on the draft -> final transition.
create or replace function public.session_notes_on_finalize()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_package uuid;
begin
  if new.status <> 'final' then
    return new;
  end if;

  if tg_op = 'UPDATE' and old.status = 'final' then
    return new;
  end if;

  -- Mark the appointment completed (a cancelled appointment is left alone).
  update public.appointments
  set status = 'completed'
  where id = new.appointment_id
    and status <> 'cancelled';

  -- Decrement one session from the oldest active package. A patient may also be
  -- seen without a package (a single cash-paid session); there is then nothing to
  -- decrement and the note is still saved — a clinical record is never blocked by
  -- a commercial one.
  select pp.id into target_package
  from public.patient_packages pp
  where pp.patient_id = new.patient_id
    and pp.status = 'active'
    and pp.used_sessions < pp.total_sessions
  order by pp.purchased_at
  limit 1
  for update;

  if target_package is not null then
    update public.patient_packages
    set used_sessions = used_sessions + 1,
        status = case
          when used_sessions + 1 >= total_sessions then 'completed'
          else status
        end
    where id = target_package;
  end if;

  return new;
end;
$$;

create trigger session_notes_on_finalize_trigger
  after insert or update of status on public.session_notes
  for each row execute function public.session_notes_on_finalize();

-- finalized_at is stamped by the server.
create or replace function public.session_notes_stamp_finalized_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status = 'final' and new.finalized_at is null then
    new.finalized_at := now();
  end if;
  return new;
end;
$$;

create trigger session_notes_stamp_finalized_at_trigger
  before insert or update of status on public.session_notes
  for each row execute function public.session_notes_stamp_finalized_at();
