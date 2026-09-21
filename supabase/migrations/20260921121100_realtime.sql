-- Realtime (docs/01-BACKEND.md § 5).
--
-- The calendar and the dashboard live-status card subscribe to appointment
-- changes. The realtime publication is subject to RLS: a subscriber only sees
-- changes to rows their policies allow.

alter publication supabase_realtime add table public.appointments;
alter publication supabase_realtime add table public.session_notes;

-- So UPDATE events also carry the old row: when an appointment is moved in the
-- calendar, only the old record reveals that the previous slot is now free.
alter table public.appointments replica identity full;
