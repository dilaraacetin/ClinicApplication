-- Restrict which clinic columns an admin may update. RLS cannot restrict
-- columns, so `clinics_update` alone lets an admin rewrite anything, including
-- the SMS allowance, which becomes a commercial limit once tied to a plan.
--
-- An allowlist rather than a blocklist: a column added later is protected
-- by default.
create or replace function public.clinics_restrict_columns()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  changed text[];
begin
  -- The service role (billing, sender) acts on the clinic, not as it.
  if current_setting('role', true) = 'service_role' then
    return new;
  end if;

  select array_agg(n.key order by n.key)
  into changed
  from jsonb_each(to_jsonb(new)) n
  where n.value is distinct from (to_jsonb(old) -> n.key)
    -- Only the clinic's own descriptive fields.
    and n.key <> all (array['name', 'address', 'phone', 'timezone', 'updated_at']);

  if changed is not null then
    raise exception
      'Klinik kaydında yalnızca ad, adres, telefon ve saat dilimi değiştirilebilir. Reddedilen: %',
      array_to_string(changed, ', ')
      using errcode = '42501';
  end if;

  return new;
end;
$$;

-- Fires before clinics_set_updated_at (same timing runs in name order, and
-- "restrict" sorts before "set"), so it sees what the caller asked for.
create trigger clinics_restrict_columns_trigger
  before update on public.clinics
  for each row execute function public.clinics_restrict_columns();

-- ---------------------------------------------------------------------------
-- audit_write reads clinic_id through jsonb so it also works on `clinics`,
-- which has no clinic_id column: a missing key yields null and `id` is used.
-- Other audited tables still resolve clinic_id first.
-- ---------------------------------------------------------------------------
create or replace function public.audit_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  row_data jsonb;
  row_clinic uuid;
  row_id uuid;
  changed text[];
begin
  row_data := to_jsonb(case when tg_op = 'DELETE' then old else new end);

  row_clinic := coalesce(
    (row_data ->> 'clinic_id')::uuid,
    -- `clinics` itself: the row IS the clinic.
    (row_data ->> 'id')::uuid
  );
  row_id := (row_data ->> 'id')::uuid;

  -- Only the names of changed fields are kept, never their values.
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
  'Records writes on the audited tables into audit_logs. Field values are not logged, only the names of the changed fields. The clinic is read from clinic_id, or from id for the clinics table itself.';

-- Changes to the clinic record are audited like other tables.
create trigger clinics_audit
  after insert or update or delete on public.clinics
  for each row execute function public.audit_write();
