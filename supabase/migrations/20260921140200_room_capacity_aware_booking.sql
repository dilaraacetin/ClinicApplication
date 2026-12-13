-- Room bookings honour rooms.capacity.
--
-- An exclusion constraint cannot count or read another table, so the room rule
-- is a trigger. The therapist exclusion constraint stays: a person is always
-- capacity 1. A per-room transaction-scoped advisory lock serialises the check,
-- so two concurrent bookings cannot both see a free seat. The raise keeps
-- errcode 23P01 (exclusion_violation) so clients mapping that code still work.

alter table public.appointments
  drop constraint appointments_room_no_overlap;

create or replace function public.appointments_check_room_capacity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  room_capacity int;
  overlapping int;
begin
  -- A cancelled appointment frees its seat.
  if new.status = 'cancelled' then
    return new;
  end if;

  select r.capacity into room_capacity
  from public.rooms r
  where r.id = new.room_id;

  if room_capacity is null then
    raise exception 'The room does not exist.';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(new.room_id::text, 0)
  );

  select count(*)
  into overlapping
  from public.appointments a
  where a.room_id = new.room_id
    and a.id <> new.id
    and a.status <> 'cancelled'
    and pg_catalog.tstzrange(a.starts_at, a.ends_at)
        && pg_catalog.tstzrange(new.starts_at, new.ends_at);

  if overlapping >= room_capacity then
    raise exception
      'Room is full for this slot: capacity % already taken.', room_capacity
      using errcode = '23P01';
  end if;

  return new;
end;
$$;

-- Runs after appointments_check_clinic_trigger (name order), so the room is
-- known to belong to the clinic before its capacity is read.
create trigger appointments_check_room_capacity_trigger
  before insert or update of room_id, starts_at, ends_at, status
  on public.appointments
  for each row execute function public.appointments_check_room_capacity();
