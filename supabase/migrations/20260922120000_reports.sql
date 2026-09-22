-- Reports for the clinic owner (docs/02-MOBILE.md § 3.2 lists the tile; the
-- content is not specified anywhere, so this answers the questions an owner
-- asks first: what came in, what is still owed, what was sold, what was done).
--
-- Admin only. Both functions are `security invoker`, so RLS applies: a
-- therapist calling them sees only their own rows, which is why the screen is
-- also gated on the admin role.

create or replace function public.get_revenue_summary(p_from date, p_to date)
returns table (
  -- Money actually received in the period.
  collected numeric,
  payment_count int,
  -- Everything still owed, clinic-wide and as of now — not period-scoped,
  -- because a debt does not belong to the month it was incurred in.
  outstanding numeric,
  outstanding_patients int,
  -- Packages sold in the period, at the price they were sold for.
  packages_sold int,
  packages_value numeric,
  -- Sessions actually delivered in the period.
  sessions_delivered int,
  new_patients int
)
language sql
stable
set search_path = public, extensions
as $$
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
$$;

grant execute on function public.get_revenue_summary(date, date) to authenticated;

-- Collected revenue per month, for the report's bar chart. Months with no
-- payments are returned as zero so the chart has no gaps.
create or replace function public.get_monthly_revenue(p_months int default 6)
returns table (
  month date,
  collected numeric,
  sessions_delivered int
)
language sql
stable
set search_path = public, extensions
as $$
  with clinic as (
    select c.timezone from public.clinics c where c.id = public.current_clinic_id()
  ),
  months as (
    select (date_trunc('month', current_date) - (offset_months || ' months')::interval)::date as month
    from generate_series(greatest(p_months, 1) - 1, 0, -1) as offset_months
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
$$;

grant execute on function public.get_monthly_revenue(int) to authenticated;
