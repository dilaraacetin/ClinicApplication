-- ===========================================================================
-- Is the seed still today's? (pgTAP)
--
-- Run with:  supabase test db
--
-- Named to sort first, so it is the first thing the suite says.
--
-- The seed builds its appointments relative to current_date, so a database
-- left alone overnight has no appointments "today". Several tests then fail at
-- once — the day summary counts 0 instead of 18, the morning agenda reaches
-- nobody, the recurring series finds no busy slot to skip — and every one of
-- those failures points at the wrong thing. It cost real time three times in
-- one week of work on this repository before this file existed.
--
-- The fix is one command, and the point of this test is to name it instead of
-- leaving somebody to deduce it from five unrelated-looking failures:
--
--     npm run db:reset
-- ===========================================================================

begin;

create extension if not exists pgtap with schema extensions;

select plan(1);

select isnt_empty(
  $$ select 1 from public.appointments
     where starts_at >= current_date
       and starts_at < current_date + 1 $$,
  'The seed has appointments for today — if this fails the rest of the suite '
  'is measuring a stale database, not a regression. Run: npm run db:reset'
);

select * from finish();

rollback;
