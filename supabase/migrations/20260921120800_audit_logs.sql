-- Audit log (KVKK technical measure — docs/00-PROJE-GENEL.md § 7.2).
--
-- Every access to and every change of a patient record is logged: who, when,
-- which record, which operation. The table is INSERT-only; nobody can update or
-- delete from it. Patient names, diagnoses and note contents are never written
-- to `meta` — it holds metadata only, such as which fields changed.

create table public.audit_logs (
  id bigint generated always as identity primary key,
  clinic_id uuid not null references public.clinics (id) on delete cascade,
  actor_id uuid references public.profiles (id) on delete set null,
  action text not null check (action in ('read', 'insert', 'update', 'delete')),
  entity text not null,
  entity_id uuid,
  at timestamptz not null default now(),
  meta jsonb
);

create index audit_logs_clinic_at_idx on public.audit_logs (clinic_id, at desc);
create index audit_logs_entity_idx on public.audit_logs (entity, entity_id, at desc);
create index audit_logs_actor_idx on public.audit_logs (actor_id, at desc);

-- No role is granted update or delete, and no RLS policy is written for them
-- either, so both layers are closed.
revoke update, delete on public.audit_logs from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Write triggers
-- ---------------------------------------------------------------------------

create or replace function public.audit_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  row_clinic uuid;
  row_id uuid;
  changed text[];
begin
  if tg_op = 'DELETE' then
    row_clinic := old.clinic_id;
    row_id := old.id;
  else
    row_clinic := new.clinic_id;
    row_id := new.id;
  end if;

  -- ONLY the names of the changed fields are kept; their values are never logged.
  if tg_op = 'UPDATE' then
    select array_agg(key)
    into changed
    from jsonb_each(to_jsonb(new)) n
    where n.value is distinct from (to_jsonb(old) -> n.key)
      -- updated_at changes on every UPDATE and carries no information.
      and n.key <> 'updated_at';
  end if;

  insert into public.audit_logs (clinic_id, actor_id, action, entity, entity_id, meta)
  values (
    row_clinic,
    public.current_profile_id(),
    lower(tg_op),
    tg_table_name,
    row_id,
    case when changed is null then null else jsonb_build_object('changed_fields', changed) end
  );

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

comment on function public.audit_write() is
  'Records writes on the patients and session_notes tables into audit_logs. Field values are not logged, only the names of the changed fields.';

create trigger patients_audit
  after insert or update or delete on public.patients
  for each row execute function public.audit_write();

create trigger session_notes_audit
  after insert or update or delete on public.session_notes
  for each row execute function public.audit_write();

create trigger note_amendments_audit
  after insert on public.note_amendments
  for each row execute function public.audit_write();

create trigger patient_packages_audit
  after insert or update or delete on public.patient_packages
  for each row execute function public.audit_write();

create trigger payments_audit
  after insert or update or delete on public.payments
  for each row execute function public.audit_write();

-- ---------------------------------------------------------------------------
-- Read auditing
--
-- The client calls this RPC when a patient detail screen opens
-- (docs/02-MOBILE.md § 3.7). Only patients the user can see under RLS can be
-- logged, so a claimed access to another clinic's patient never gets recorded.
-- ---------------------------------------------------------------------------

create or replace function public.log_patient_access(p_patient_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid;
  actor_clinic uuid;
begin
  actor := public.current_profile_id();
  actor_clinic := public.current_clinic_id();

  if actor is null or actor_clinic is null then
    raise exception 'No active session.';
  end if;

  if not exists (
    select 1 from public.patients p
    where p.id = p_patient_id and p.clinic_id = actor_clinic
  ) then
    raise exception 'Patient not found.';
  end if;

  insert into public.audit_logs (clinic_id, actor_id, action, entity, entity_id, meta)
  values (actor_clinic, actor, 'read', 'patients', p_patient_id,
          jsonb_build_object('source', 'patient_detail'));
end;
$$;

grant execute on function public.log_patient_access(uuid) to authenticated;
