-- Hold `clinics_update` to what a clinic admin actually has business changing.
--
-- The policy grants an admin UPDATE on their own clinic row, and RLS cannot
-- express a column restriction — its WITH CHECK only guards which row. So an
-- admin can currently rewrite any column, including `sms_daily_limit`, which
-- is the one thing standing between a bug and a four-figure SMS invoice.
--
-- Today that is a self-imposed circuit breaker and raising it only hurts the
-- clinic that raised it. The moment an allowance belongs to a subscription
-- plan it becomes a commercial limit, and a limit the limited party can edit
-- is not a limit. The guard goes in before those columns exist rather than
-- after.

-- ---------------------------------------------------------------------------
-- An ALLOWLIST, not a blocklist
--
-- `patients_restrict_therapist_columns` names the columns a therapist may not
-- touch, which means every column added since has been permitted by default —
-- a quiet way to widen access by writing a migration. This names the four a
-- clinic admin MAY change, so a `paid_until` added tomorrow is protected the
-- day it appears, with nobody having to remember.
-- ---------------------------------------------------------------------------
create or replace function public.clinics_restrict_columns()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  changed text[];
begin
  -- The service role is the billing side and the sender; both act on the
  -- clinic rather than as it.
  if current_setting('role', true) = 'service_role' then
    return new;
  end if;

  select array_agg(n.key order by n.key)
  into changed
  from jsonb_each(to_jsonb(new)) n
  where n.value is distinct from (to_jsonb(old) -> n.key)
    -- The clinic's own description of itself, and nothing else.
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
-- The audit trail did not cover the clinic row
--
-- `audit_write` reads `new.clinic_id`, which every audited table has and
-- `clinics` does not — attaching it as it stood would have failed on the first
-- update with "record new has no field clinic_id".
--
-- Reading the column through jsonb instead of as a field makes the lookup
-- total: a missing key comes back null rather than raising, so the clinic's own
-- `id` can stand in. Every existing trigger keeps the behaviour it had, because
-- for those tables `clinic_id` is still found first.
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
  'Records writes on the audited tables into audit_logs. Field values are not logged, only the names of the changed fields. The clinic is read from clinic_id, or from id for the clinics table itself.';

-- A clinic's own record is now audited like everything else. Renaming the
-- clinic, moving it, or changing an allowance all leave a trace.
create trigger clinics_audit
  after insert or update or delete on public.clinics
  for each row execute function public.audit_write();
