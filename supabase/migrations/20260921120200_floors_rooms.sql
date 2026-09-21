-- Floor and room structure. The admin edits it from Settings; because the app
-- will be sold to other clinics the layout is data-driven rather than fixed.

create table public.floors (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics (id) on delete cascade,
  name text not null,
  -- Drives the floor ordering on screen and the n in the `K{n}` tag.
  sort_order int not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (clinic_id, sort_order)
);

create index floors_clinic_id_idx on public.floors (clinic_id);

create trigger floors_set_updated_at
  before update on public.floors
  for each row execute function public.set_updated_at();

create table public.rooms (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics (id) on delete cascade,
  floor_id uuid not null references public.floors (id) on delete cascade,
  name text not null,
  -- The n in the `S{n}` tag, and the ordering of the room columns.
  sort_order int not null default 1,
  room_type text not null default 'reformer'
    check (room_type in ('reformer', 'fizyoterapi')),
  capacity int not null default 1 check (capacity > 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (floor_id, sort_order)
);

create index rooms_floor_id_idx on public.rooms (floor_id);
create index rooms_clinic_id_idx on public.rooms (clinic_id);

create trigger rooms_set_updated_at
  before update on public.rooms
  for each row execute function public.set_updated_at();

-- A room must always belong to the same clinic as its floor, so a client bug
-- cannot attach a room to a floor owned by another clinic.
create or replace function public.rooms_check_clinic()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  floor_clinic uuid;
begin
  select f.clinic_id into floor_clinic from public.floors f where f.id = new.floor_id;
  if floor_clinic is null or floor_clinic <> new.clinic_id then
    raise exception 'A room must belong to the same clinic as its floor.';
  end if;
  return new;
end;
$$;

create trigger rooms_check_clinic_trigger
  before insert or update of clinic_id, floor_id on public.rooms
  for each row execute function public.rooms_check_clinic();

-- The `K2·S3` tag is derived client-side; this view provides the same format
-- server-side for reports and RPCs.
-- security_invoker: the view is evaluated under the calling user's RLS
-- policies, so RLS cannot be bypassed through it.
create view public.room_labels with (security_invoker = true) as
select
  r.id as room_id,
  r.clinic_id,
  r.floor_id,
  f.sort_order as floor_no,
  r.sort_order as room_no,
  'K' || f.sort_order || '·S' || r.sort_order as label,
  f.name as floor_name,
  r.name as room_name,
  r.room_type,
  r.capacity,
  r.is_active
from public.rooms r
join public.floors f on f.id = r.floor_id;
