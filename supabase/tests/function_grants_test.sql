-- ===========================================================================
-- Who may execute a `security definer` function (pgTAP)
--
-- PostgreSQL grants EXECUTE to PUBLIC on every new function, so granting only
-- to service_role does not restrict anything by itself. This checks the whole
-- schema against an explicit allowlist. Trigger functions are excluded: they
-- cannot be called directly.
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
-- A function that takes a tenant id as a parameter and trusts it (such as
-- `sms_usage(p_clinic)`) must never be here.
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
  -- Set form of can_access_patient used by the policies; same session scope.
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
-- 2) The two service-role-only functions, asserted by name so a regression
-- reads as "anyone can forge notifications" rather than a generic failure.
-- ---------------------------------------------------------------------------
select ok(
  not has_function_privilege('anon',
    'public.queue_notification(uuid, text, text, text, text, text)', 'execute'),
  'An unauthenticated client cannot write a notification'
);

select ok(
  not has_function_privilege('authenticated',
    'public.queue_notification(uuid, text, text, text, text, text)', 'execute'),
  'A logged-in user cannot forge a notification to a colleague'
);

select ok(
  not has_function_privilege('anon', 'public.sms_usage(uuid)', 'execute'),
  'An unauthenticated client cannot read a clinic''s SMS counters'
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
-- Group (a) is only safe while current_clinic_id() is null for an
-- unauthenticated caller; the guard above would not notice otherwise.
-- `is not true` keeps the check correct even if is_admin() returned NULL.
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
