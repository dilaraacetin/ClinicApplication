-- ===========================================================================
-- Small hardening fixes: is_admin() never returns NULL, measurements are
-- stamped with their recorder, clinics can be deleted despite the audit
-- trigger, and the revenue reports are admin-only with a bounded range.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- is_admin() returns false, not NULL, for a caller with no active profile.
-- `not NULL` is NULL and `if NULL then raise` does not raise, so a NULL would
-- open every `if not public.is_admin() then` guard. Elsewhere NULL already
-- behaved as false, so this cannot widen access.
-- ---------------------------------------------------------------------------
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  -- coalesce so `not is_admin()` is true for a caller with no profile.
  select coalesce((select public.current_profile_role()) = 'admin', false);
$$;

-- ---------------------------------------------------------------------------
-- The service role is exempted explicitly, like the other restriction
-- triggers; it has no profile, so is_admin() is false for it.
-- ---------------------------------------------------------------------------
create or replace function public.overtime_records_stamp_approval()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status is distinct from old.status then
    -- The service role acts on behalf of an admin through the RPCs, which do
    -- their own checking.
    if current_setting('role', true) <> 'service_role' and not public.is_admin() then
      raise exception 'Mesai kaydının durumunu yalnızca yönetici değiştirebilir.'
        using errcode = '42501';
    end if;
    new.approved_by := public.current_profile_id();
    new.approved_at := now();
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- recorded_by is stamped from the session, not taken from the request:
-- patient_measurements_update keys on it, so a forged value would grant edit
-- rights to someone else. session_notes signs itself the same way.
-- ---------------------------------------------------------------------------
create or replace function public.patient_measurements_stamp_recorder()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- The service role has no profile to attribute a row to, so it keeps
  -- whatever it passed; every other caller is stamped as themselves.
  if current_setting('role', true) = 'service_role' then
    return new;
  end if;

  new.recorded_by := public.current_profile_id();
  return new;
end;
$$;

create trigger patient_measurements_stamp_recorder_trigger
  before insert on public.patient_measurements
  for each row execute function public.patient_measurements_stamp_recorder();

-- ---------------------------------------------------------------------------
-- Deleting a clinic must not write an audit row: it would reference the clinic
-- being deleted and fail the foreign key. audit_logs.clinic_id cascades, so the
-- whole trail goes with the clinic anyway. Needed for offboarding (e.g. a KVKK
-- erasure request); exporting the records first is a separate process.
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
  -- No audit row for a deleted clinic; its trail cascades away.
  if tg_op = 'DELETE' and tg_table_name = 'clinics' then
    return old;
  end if;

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

-- ---------------------------------------------------------------------------
-- Revenue reports are an admin module; the rule is enforced here, not only by
-- the screen. The bodies are plpgsql only so the guard can raise.
-- ---------------------------------------------------------------------------
create or replace function public.get_revenue_summary(p_from date, p_to date)
returns table (
  collected numeric,
  payment_count integer,
  outstanding numeric,
  outstanding_patients integer,
  packages_sold integer,
  packages_value numeric,
  sessions_delivered integer,
  new_patients integer
)
language plpgsql
stable
set search_path = 'public', 'extensions'
as $$
begin
  if not public.is_admin() then
    raise exception 'Raporlar yalnızca yöneticiye açıktır.' using errcode = '42501';
  end if;

  return query
  with clinic as (
    select c.id, c.timezone
    from public.clinics c
    where c.id = public.current_clinic_id()
  ),
  bounds as (
    select
      (p_from::timestamp at time zone clinic.timezone) as period_start,
      ((p_to + 1)::timestamp at time zone clinic.timezone) as period_end
    from clinic
  )
  select
    coalesce((
      select sum(pay.amount) from public.payments pay, bounds b
      where pay.paid_at >= b.period_start and pay.paid_at < b.period_end
    ), 0),
    (
      select count(*)::int from public.payments pay, bounds b
      where pay.paid_at >= b.period_start and pay.paid_at < b.period_end
    ),
    coalesce((
      select sum(pb.balance_due) from public.patient_balances pb
      where pb.balance_due > 0
    ), 0),
    (
      select count(*)::int from public.patient_balances pb
      where pb.balance_due > 0
    ),
    (
      select count(*)::int from public.patient_packages pp, bounds b
      where pp.purchased_at >= b.period_start and pp.purchased_at < b.period_end
        and pp.status <> 'cancelled'
    ),
    coalesce((
      select sum(pp.price) from public.patient_packages pp, bounds b
      where pp.purchased_at >= b.period_start and pp.purchased_at < b.period_end
        and pp.status <> 'cancelled'
    ), 0),
    (
      select count(*)::int from public.appointments a, bounds b
      where a.starts_at >= b.period_start and a.starts_at < b.period_end
        and a.status = 'completed'
    ),
    (
      select count(*)::int from public.patients p, bounds b
      where p.created_at >= b.period_start and p.created_at < b.period_end
    );
end;
$$;

create or replace function public.get_monthly_revenue(p_months integer default 6)
returns table (month date, collected numeric, sessions_delivered integer)
language plpgsql
stable
set search_path = 'public', 'extensions'
as $$
declare
  months_wanted int;
begin
  if not public.is_admin() then
    raise exception 'Raporlar yalnızca yöneticiye açıktır.' using errcode = '42501';
  end if;

  -- Clamped to 1..36: very large values overflow the timestamp range (22008),
  -- and more than three years is unreadable on the chart.
  months_wanted := least(greatest(coalesce(p_months, 6), 1), 36);

  return query
  with clinic as (
    select c.timezone from public.clinics c where c.id = public.current_clinic_id()
  ),
  months as (
    select (date_trunc('month', current_date) - (offset_months || ' months')::interval)::date as month
    from generate_series(months_wanted - 1, 0, -1) as offset_months
  ),
  bounds as (
    select
      m.month,
      (m.month::timestamp at time zone clinic.timezone) as month_start,
      ((m.month + interval '1 month')::timestamp at time zone clinic.timezone) as month_end
    from months m, clinic
  )
  select
    b.month,
    coalesce((
      select sum(pay.amount) from public.payments pay
      where pay.paid_at >= b.month_start and pay.paid_at < b.month_end
    ), 0),
    coalesce((
      select count(*)::int from public.appointments a
      where a.starts_at >= b.month_start and a.starts_at < b.month_end
        and a.status = 'completed'
    ), 0)
  from bounds b
  order by b.month;
end;
$$;
