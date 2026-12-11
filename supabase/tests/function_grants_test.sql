-- ===========================================================================
-- Who may execute a `security definer` function (pgTAP)
--
-- Run with:  supabase test db
--
-- This file exists because of finding B4 in docs/test-raporu-2026-10-02.md.
-- `queue_notification` was GRANTed to service_role and nothing else, which
-- reads as "service role only" and is not. PostgreSQL grants EXECUTE to PUBLIC
-- on every new function, so `anon` and `authenticated` kept the privilege they
-- were never meant to have. With the app's public anon key alone, an
-- unauthenticated client could write any text to any member of staff and have
-- it pushed to their phone.
--
-- A test naming those two functions would have caught that one bug and no
-- future one. So this test asks the schema-wide question instead: which
-- `security definer` functions can an unauthenticated caller reach? Anything
-- not on the list below fails, and adding to the list is a deliberate edit
-- somebody has to justify in review.
--
-- Trigger functions are excluded. They are reachable in the privilege sense,
-- but calling one directly raises `trigger functions can only be called as
-- triggers`, so the grant cannot be used for anything.
-- ===========================================================================

begin;

create extension if not exists pgtap with schema extensions;

select plan(7);

-- ---------------------------------------------------------------------------
-- The allowlist
--
-- Two kinds of function belong here, and nothing else:
--
--   (a) Session-scoped readers. They derive the clinic from the caller's JWT
--       via current_clinic_id(), which is null for an unauthenticated caller,
--       so they return nothing to one. Asserted below, not assumed.
--
--   (b) Functions that check the caller's role in their own body before doing
--       anything, and raise 42501 otherwise.
--
-- What must never be here is a function that takes a tenant id as a PARAMETER
-- and trusts it. That was the second half of B4: `sms_usage(p_clinic)` handed
-- any caller any clinic's SMS counters, because the clinic came from the
-- argument rather than from the session.
-- ---------------------------------------------------------------------------
create temporary table allowed_for_anon (proname text primary key) on commit drop;

insert into allowed_for_anon (proname) values
  -- (a) session-scoped: null clinic for an anonymous caller
  ('current_clinic_id'),
  ('current_profile'),
  ('current_profile_id'),
  ('current_profile_role'),
  ('is_admin'),
  ('can_access_patient'),
  -- The set form of can_access_patient, which the policies test membership of
  -- instead of calling the per-row version (finding B2). Same three rules and
  -- the same session scope, so it belongs in the same group.
  ('accessible_patient_ids'),
  ('clinic_sms_status'),
  ('employee_emails'),
  ('employee_record_summary'),
  ('my_sms_usage'),
  -- (b) role checked in the body
  ('log_patient_access'),
  ('log_patient_timeline_view'),
  ('log_patient_export'),
  ('set_clinic_sms_credentials'),
  ('clear_clinic_sms_credentials');

-- ---------------------------------------------------------------------------
-- 1) The guard: nothing outside the allowlist is reachable unauthenticated
-- ---------------------------------------------------------------------------
select is_empty(
  $$ select p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')'
     from pg_proc p
     join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.prosecdef
       and p.prorettype <> 'trigger'::regtype
       and has_function_privilege('anon', p.oid, 'execute')
       and p.proname not in (select proname from allowed_for_anon) $$,
  'No security definer function outside the allowlist is executable by anon'
);

select is_empty(
  $$ select p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')'
     from pg_proc p
     join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.prosecdef
       and p.prorettype <> 'trigger'::regtype
       and has_function_privilege('authenticated', p.oid, 'execute')
       and p.proname not in (select proname from allowed_for_anon) $$,
  'No security definer function outside the allowlist is executable by a logged-in user'
);

-- ---------------------------------------------------------------------------
-- 2) The two functions finding B4 actually names
--
-- Kept as their own assertions so that a regression reads as "anyone can forge
-- notifications again" rather than as a failure of the generic guard.
-- ---------------------------------------------------------------------------
select ok(
  not has_function_privilege('anon',
    'public.queue_notification(uuid, text, text, text, text, text)', 'execute'),
  'An unauthenticated client cannot write a notification (B4)'
);

select ok(
  not has_function_privilege('authenticated',
    'public.queue_notification(uuid, text, text, text, text, text)', 'execute'),
  'A logged-in user cannot forge a notification to a colleague (B4)'
);

select ok(
  not has_function_privilege('anon', 'public.sms_usage(uuid)', 'execute'),
  'An unauthenticated client cannot read a clinic''s SMS counters (B4)'
);

-- The sender still has to be able to call both.
select ok(
  has_function_privilege('service_role',
    'public.queue_notification(uuid, text, text, text, text, text)', 'execute')
  and has_function_privilege('service_role', 'public.sms_usage(uuid)', 'execute'),
  'The service role keeps both functions'
);

-- ---------------------------------------------------------------------------
-- 3) The allowlist's own premise
--
-- Group (a) is only safe while current_clinic_id() really is null for an
-- unauthenticated caller. If that ever stopped being true, every reader on the
-- list would start answering strangers, and the guard above would still pass.
--
-- Note `is not true` rather than `not public.is_admin()`. is_admin() is
-- `current_profile_role() = 'admin'`, and for a caller with no profile row
-- that comparison is NULL, not false. NULL is harmless in a policy's USING
-- clause and in a WHERE, which is everywhere it is used today — but
-- `not NULL` is NULL, and `if NULL then raise` does not raise. There is one
-- unguarded instance of that pattern in the schema
-- (overtime_records_stamp_approval); RLS refuses the write before the trigger
-- is reached, so it is not exploitable, and it is reported rather than
-- silently changed here, because making is_admin() return false would alter
-- behaviour for every service_role caller at once.
-- ---------------------------------------------------------------------------
set local role anon;

select ok(
  public.current_clinic_id() is null
    and public.current_profile_id() is null
    and public.is_admin() is not true,
  'An anonymous caller has no clinic, no profile and no admin rights'
);

reset role;

select * from finish();

rollback;
