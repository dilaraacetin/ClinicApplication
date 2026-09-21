-- Clinics and user profiles.

create table public.clinics (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  -- For the multi-clinic sales model: working-hour and overtime calculations
  -- happen in this time zone. In the first release every clinic is in Türkiye.
  timezone text not null default 'Europe/Istanbul',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger clinics_set_updated_at
  before update on public.clinics
  for each row execute function public.set_updated_at();

-- One-to-one with auth.users. Role, clinic and display name are read from here.
create table public.profiles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users (id) on delete cascade,
  clinic_id uuid not null references public.clinics (id) on delete restrict,
  full_name text not null,
  role text not null check (role in ('admin', 'therapist', 'receptionist')),
  -- e.g. "Fizyoterapist", "Reformer eğitmeni"
  title text,
  employment_type text not null default 'full_time'
    check (employment_type in ('full_time', 'part_time')),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index profiles_clinic_id_idx on public.profiles (clinic_id);
create index profiles_role_idx on public.profiles (clinic_id, role) where is_active;

create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- RLS helpers
--
-- These functions are called from inside the RLS policies and read the profiles
-- table. They MUST be `security definer`: otherwise the policy on profiles would
-- call itself and recurse infinitely.
--
-- NAMING NOTE: docs/01-BACKEND.md § 3 calls this function `current_role()`, but
-- `current_role` is a reserved keyword in PostgreSQL and cannot be used as a
-- function name. It was renamed to `current_profile_role()`.
-- ---------------------------------------------------------------------------

create or replace function public.current_profile()
returns public.profiles
language sql
stable
security definer
set search_path = ''
as $$
  select p.*
  from public.profiles p
  where p.user_id = (select auth.uid())
    and p.is_active
  limit 1;
$$;

create or replace function public.current_clinic_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select p.clinic_id
  from public.profiles p
  where p.user_id = (select auth.uid())
    and p.is_active
  limit 1;
$$;

create or replace function public.current_profile_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select p.role
  from public.profiles p
  where p.user_id = (select auth.uid())
    and p.is_active
  limit 1;
$$;

-- The signed-in user's profiles.id. Columns such as appointments.therapist_id
-- hold profiles.id, not auth.users.id.
create or replace function public.current_profile_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select p.id
  from public.profiles p
  where p.user_id = (select auth.uid())
    and p.is_active
  limit 1;
$$;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.current_profile_role() = 'admin';
$$;

comment on function public.current_profile_role() is
  'The signed-in user''s role. This is current_role() from docs/01-BACKEND.md, renamed because current_role is a reserved keyword.';
