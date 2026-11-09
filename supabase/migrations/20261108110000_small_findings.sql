-- ===========================================================================
-- The remaining small findings from docs/test-raporu-2026-10-02.md:
-- B13-a, B13-d, B13-e, B15 and B16.
--
-- None of them is urgent on its own. They are here together because each one
-- is a place where a rule is stated in a way that happens to work rather than
-- in a way that cannot fail, and that is worth closing while the findings are
-- still in front of us.
--
-- Not included: B12. The report asks the client to retry once on a deadlock
-- (40P01) so the second attempt returns the real "this slot is taken" error.
-- That already happens — `mutations: { retry: 1 }` in lib/query-client.ts
-- retries every failed write once, and by then the other transaction has
-- committed, so the retry gets 23P01 and the user sees the right sentence. No
-- change was needed; a comment was added there instead, because the retry is
-- now load-bearing for two separate findings.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- B16 · is_admin() answered NULL instead of false
--
-- `current_profile_role() = 'admin'` is NULL when the caller has no active
-- profile, so is_admin() was NULL rather than false. In a policy's USING
-- clause and in a WHERE that makes no difference — both exclude the row. But
-- `not NULL` is NULL, and `if NULL then raise` does not raise, so every guard
-- written `if not public.is_admin() then` was open to a caller with no
-- profile.
--
-- Nothing was exploitable through it: the one unguarded instance
-- (overtime_records_stamp_approval) sits behind an RLS policy that refuses the
-- write first, and the other call sites test `actor is null` beforehand. It
-- was a trap waiting for the next guard somebody writes, which is reason
-- enough.
--
-- Returning false cannot widen anything. Everywhere NULL was used it already
-- behaved as false; the only place the two differ is under `not`, and there
-- false is the safe answer.
-- ---------------------------------------------------------------------------
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  -- coalesce, not a bare comparison: see the note above. A caller with no
  -- active profile is not an admin, and must not be able to make `not
  -- is_admin()` evaluate to anything other than true.
  select coalesce((select public.current_profile_role()) = 'admin', false);
$$;

-- ---------------------------------------------------------------------------
-- …and the guard that depended on the old answer
--
-- overtime_records_stamp_approval was the odd one out among the restriction
-- triggers: notifications_restrict_update, clinics_restrict_columns and
-- profiles_restrict_self_update all let the service role through explicitly,
-- and this one let it through only by accident, because is_admin() came back
-- NULL for a caller with no profile. With is_admin() fixed, the exemption has
-- to be stated.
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
-- B13-a · recorded_by was whatever the client said it was
--
-- patient_measurements.recorded_by came straight from the request, so a
-- therapist could file a measurement under reception's name — and because
-- patient_measurements_update keys on recorded_by, that also handed the right
-- to edit it to somebody who never took it.
--
-- The honest client already sends its own profile id, so stamping it changes
-- nothing for the app and removes the choice from a crafted request. Same
-- reasoning as session_notes, which has always signed itself.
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
-- B15 · a clinic could not be deleted at all
--
-- The audit trigger writes a row FOR the delete, that row carries the
-- clinic_id, and audit_logs.clinic_id references clinics — so deleting a
-- clinic failed on its own audit entry. Nothing in the app deletes a clinic,
-- which is why nobody hit it; it stops being harmless the moment a clinic has
-- to be offboarded, and a KVKK erasure request can force exactly that.
--
-- The audit row is skipped rather than kept, because there is nothing for it
-- to be kept in: audit_logs.clinic_id cascades, so a deleted clinic's entire
-- trail goes with it. A row recording "this clinic was deleted", stored inside
-- the trail that is being deleted, cannot outlive the thing it describes.
--
-- This makes the delete possible, not safe. Real offboarding means exporting
-- the clinic's records first and getting somebody to confirm it; this only
-- stops the database from refusing on a technicality.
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
  -- See the note above: the entry would reference a clinic that no longer
  -- exists, and the trail it would live in is cascading away in the same
  -- statement.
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

-- ---------------------------------------------------------------------------
-- B13-d and B13-e · the revenue reports
--
-- Two things were wrong with them and neither was the arithmetic.
--
-- p_months was unbounded, so get_monthly_revenue(100000) walked off the end of
-- the calendar and raised `22008 timestamp out of range`. Clamped to 1..36:
-- below that there is nothing to chart, above it the chart is unreadable.
--
-- And both functions were callable by a therapist. Reports are an admin module
-- (docs/00-PROJE-GENEL.md § 3) and the screen already says so, but the screen
-- saying so is courtesy — the rule belongs here. Until finding B2 was fixed
-- this also let a therapist start an eight-second query; that part is no
-- longer true, and the access rule is reason enough on its own.
--
-- The bodies are unchanged. They are wrapped in plpgsql only so that there is
-- somewhere to put the guard, since a `language sql` function cannot raise.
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

  -- Three years is already more than the chart can show legibly, and an
  -- unbounded value walked off the end of the calendar: 100000 raised
  -- `22008 timestamp out of range`.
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
