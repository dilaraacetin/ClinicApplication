-- Realtime.
--
-- The calendar and the dashboard live-status card subscribe to appointment
-- changes. The publication is subject to RLS: a subscriber only sees rows their
-- policies allow.

alter publication supabase_realtime add table public.appointments;
alter publication supabase_realtime add table public.session_notes;

-- UPDATE events carry the old row: when an appointment is moved, only the old
-- record reveals that the previous slot is now free.
alter table public.appointments replica identity full;
