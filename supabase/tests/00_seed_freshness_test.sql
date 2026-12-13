-- ===========================================================================
-- Seed freshness check (pgTAP). Named to sort first.
--
-- The seed builds appointments relative to current_date, so a database left
-- overnight has none "today" and several unrelated-looking tests fail.
-- The fix is: npm run db:reset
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
