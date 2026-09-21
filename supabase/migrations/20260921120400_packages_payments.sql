-- Package definitions, patient packages and payments.
--
-- The balance is not stored in its own column; it is derived as
-- `price - sum(payments)` (docs/01-BACKEND.md § 2), so the payment records and
-- the balance can never drift apart.

create table public.package_definitions (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics (id) on delete cascade,
  name text not null,
  session_count int not null check (session_count > 0),
  price numeric(10, 2) not null check (price >= 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index package_definitions_clinic_id_idx on public.package_definitions (clinic_id);

create trigger package_definitions_set_updated_at
  before update on public.package_definitions
  for each row execute function public.set_updated_at();

create table public.patient_packages (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics (id) on delete cascade,
  patient_id uuid not null references public.patients (id) on delete cascade,
  -- A sold package stays valid even if its definition is deleted.
  package_definition_id uuid references public.package_definitions (id) on delete set null,
  -- Values are copied at the time of sale, so a later change to the definition does not affect it.
  total_sessions int not null check (total_sessions > 0),
  used_sessions int not null default 0 check (used_sessions >= 0),
  price numeric(10, 2) not null check (price >= 0),
  purchased_at timestamptz not null default now(),
  status text not null default 'active'
    check (status in ('active', 'completed', 'cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Used sessions can never exceed the total.
  constraint patient_packages_used_within_total check (used_sessions <= total_sessions)
);

create index patient_packages_patient_idx on public.patient_packages (patient_id);
create index patient_packages_active_idx
  on public.patient_packages (patient_id, purchased_at)
  where status = 'active';
create index patient_packages_clinic_idx on public.patient_packages (clinic_id);

create trigger patient_packages_set_updated_at
  before update on public.patient_packages
  for each row execute function public.set_updated_at();

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics (id) on delete cascade,
  patient_package_id uuid not null references public.patient_packages (id) on delete cascade,
  -- Partial payments are allowed.
  amount numeric(10, 2) not null check (amount > 0),
  paid_at timestamptz not null default now(),
  method text not null default 'cash' check (method in ('cash', 'card', 'transfer')),
  received_by uuid references public.profiles (id) on delete set null,
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index payments_package_idx on public.payments (patient_package_id);
create index payments_clinic_paid_at_idx on public.payments (clinic_id, paid_at);

create trigger payments_set_updated_at
  before update on public.payments
  for each row execute function public.set_updated_at();

-- Remaining sessions and balance per patient. The patient list, patient detail
-- and day summary all read from here, so no screen rolls its own calculation.
create view public.patient_balances with (security_invoker = true) as
select
  p.id as patient_id,
  p.clinic_id,
  coalesce(sum(pp.total_sessions) filter (where pp.status = 'active'), 0)::int
    as total_sessions,
  coalesce(sum(pp.used_sessions) filter (where pp.status = 'active'), 0)::int
    as used_sessions,
  coalesce(
    sum(pp.total_sessions - pp.used_sessions) filter (where pp.status = 'active'),
    0
  )::int as remaining_sessions,
  -- Balance = total price of active packages - payments made against them.
  -- A positive value means debt, rendered in the UI as `−₺1.200`.
  coalesce(sum(pp.price) filter (where pp.status <> 'cancelled'), 0)
    - coalesce(
        (
          select sum(pay.amount)
          from public.payments pay
          join public.patient_packages pp2 on pp2.id = pay.patient_package_id
          where pp2.patient_id = p.id and pp2.status <> 'cancelled'
        ),
        0
      ) as balance_due
from public.patients p
left join public.patient_packages pp on pp.patient_id = p.id
group by p.id, p.clinic_id;
