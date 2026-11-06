-- ===========================================================================
-- Findings B1, B4, B9, B10, B11 from docs/test-raporu-2026-10-02.md
--
-- Five defects that share one shape: the rule was written correctly for one
-- caller at a time, and nothing held it still while a second caller read the
-- same state. Four are fixed with a lock; one was never reachable at all.
--
-- What is NOT in this migration: B5 (double SMS), B6 (double push),
-- B7 (double payment) and B8 (session deducted from a cancelled appointment).
-- Those need a new column or a new status value, which is a schema decision
-- rather than a lock, and they are tracked separately.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- B4 · Critical · queue_notification and sms_usage were callable by anyone
--
-- Both are `security definer`, and both were only ever GRANTed to service_role.
-- A grant does not take anything away: PostgreSQL gives EXECUTE to PUBLIC on
-- every new function, so `anon` and `authenticated` still inherited it. With
-- nothing but the app's public anon key, an unauthenticated client could write
-- any text, to any member of staff, under any notification type, and have it
-- pushed to their phone. Verified against the running stack on 2026-11-06:
-- HTTP 200, row created.
--
-- Every other service-only function in this schema already carries the
-- matching REVOKE. These two were missed, which is exactly why the guard test
-- added in notifications_test.sql checks the whole schema rather than these
-- two names.
--
-- sms_usage leaks much less — a clinic's SMS counters, no patient data — but
-- it leaks it for ANY clinic id, because it takes the clinic as a parameter
-- instead of deriving it from the session. That is the distinction worth
-- keeping in mind: the clinic-scoped functions left open to `anon`
-- (clinic_sms_status, employee_emails, my_sms_usage) return nothing to an
-- unauthenticated caller because current_clinic_id() is null for them. A
-- function that accepts a tenant id has no such floor.
-- ---------------------------------------------------------------------------
revoke execute on function public.queue_notification(uuid, text, text, text, text, text)
  from public, anon, authenticated;

revoke execute on function public.sms_usage(uuid)
  from public, anon, authenticated;

-- The triggers in 20260927100100_notification_triggers.sql and the wrapper
-- my_sms_usage() call these as the `security definer` owner, so they are
-- unaffected by the revoke.

-- ---------------------------------------------------------------------------
-- B1 · Critical · a clinic could be left with no admin
--
-- The guard counted the remaining active admins and refused to let the last
-- one go. Correct for one request; wrong for two. Two admins demoting each
-- other at the same moment each ran the count before the other had committed,
-- so each saw one admin left and each was allowed through. The clinic ended up
-- with zero admins — no team management, no SMS settings, no overtime
-- approval, and no way back without direct database access.
--
-- Measured before the fix: 13 of 15 attempts for two admins demoting each
-- other, 15 of 15 for two admins demoting themselves.
--
-- The lock is per clinic, so it serialises only the writes that can actually
-- interfere. Taking it inside the `if` means an ordinary profile update pays
-- nothing for it.
--
-- This depends on READ COMMITTED, which is what PostgREST uses: the `select`
-- that runs after the lock is released takes a fresh snapshot and therefore
-- sees the other transaction's committed demotion. Under REPEATABLE READ the
-- count would still read the old snapshot and the lock would not help.
-- ---------------------------------------------------------------------------
create or replace function public.profiles_require_admin()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  active_admins int;
begin
  -- Nothing to check unless this row stopped being an active admin.
  if old.role = 'admin' and old.is_active
     and (new.role <> 'admin' or not new.is_active)
  then
    -- Serialises per clinic; a concurrent demotion queues behind this one and
    -- then counts against the committed result rather than a stale snapshot.
    perform pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtextextended('clinic_admins:' || new.clinic_id::text, 0)
    );

    select count(*) into active_admins
    from public.profiles p
    where p.clinic_id = new.clinic_id and p.role = 'admin' and p.is_active;

    if active_admins = 0 then
      raise exception 'Klinikte en az bir aktif yönetici kalmalı.'
        using errcode = '23514';
    end if;
  end if;

  return null;
end;
$$;

-- ---------------------------------------------------------------------------
-- B9 · the function to delete a clinic's SMS account had never once run
--
-- `declare secret uuid` collides with vault.secrets.secret, so
-- `delete from vault.secrets where id = secret` is ambiguous and PL/pgSQL
-- refuses to resolve it. Renaming the variable is the whole fix.
--
-- It went unnoticed because PL/pgSQL parses a statement the first time it
-- executes, and this one sits inside `if secret is not null`. A clinic with no
-- stored password never reached it and the function appeared to work. With a
-- password actually in Vault it failed every time:
--   42702 column reference "secret" is ambiguous
-- so an admin could not remove SMS credentials, and the password stayed in
-- Vault after they thought they had deleted it.
--
-- No test called this function, which is why CI never saw it. There is one now
-- (team_and_settings_test.sql), and it stores a password first so that the
-- delete branch is actually executed.
-- ---------------------------------------------------------------------------
create or replace function public.clear_clinic_sms_credentials()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_clinic uuid;
  v_secret_id uuid;
begin
  actor_clinic := public.current_clinic_id();
  if actor_clinic is null or not public.is_admin() then
    raise exception 'Bu işlem için yönetici yetkisi gerekir.' using errcode = '42501';
  end if;

  select s.password_secret_id into v_secret_id
  from public.clinic_sms_settings s where s.clinic_id = actor_clinic;

  delete from public.clinic_sms_settings where clinic_id = actor_clinic;

  if v_secret_id is not null then
    delete from vault.secrets where id = v_secret_id;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- B11 · two devices saving SMS credentials for the first time
--
-- Both calls looked for the Vault secret, both found nothing, both called
-- vault.create_secret, and the second hit the unique index on the secret name.
-- Nothing was corrupted, but the admin saw a raw database error instead of a
-- saved form. 13 of 15 attempts produced it.
--
-- Same remedy as B1, keyed on the clinic: the second call waits, then finds
-- the secret the first one created and takes the update branch.
-- ---------------------------------------------------------------------------
create or replace function public.set_clinic_sms_credentials(
  p_provider text,
  p_username text,
  p_password text,
  p_sender text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid;
  actor_clinic uuid;
  existing uuid;
  secret_name text;
begin
  actor := public.current_profile_id();
  actor_clinic := public.current_clinic_id();

  if actor is null or actor_clinic is null or not public.is_admin() then
    raise exception 'Bu işlem için yönetici yetkisi gerekir.' using errcode = '42501';
  end if;

  if btrim(coalesce(p_username, '')) = '' or btrim(coalesce(p_password, '')) = ''
     or btrim(coalesce(p_sender, '')) = '' then
    raise exception 'Kullanıcı adı, şifre ve gönderici başlığı zorunlu.' using errcode = '23514';
  end if;

  if length(p_sender) > 11 then
    raise exception 'Gönderici başlığı en fazla 11 karakter olabilir.' using errcode = '23514';
  end if;

  secret_name := 'clinic_sms_password:' || actor_clinic::text;

  -- Before the lookup, not after: the race is between the lookup and the
  -- create, so the lock has to cover both.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('clinic_sms:' || actor_clinic::text, 0)
  );

  /*
   * Resolved by NAME, not by the id in our own table.
   *
   * The two can fall out of step — a row deleted by hand, a half-finished
   * migration — and keying off the table meant trying to create a secret that
   * already existed, which fails on the unique name and leaves the clinic
   * permanently unable to save credentials. The Vault entry is the source of
   * truth for its own existence.
   */
  select v.id into existing from vault.secrets v where v.name = secret_name;

  if existing is null then
    existing := vault.create_secret(p_password, secret_name, 'Klinik SMS sağlayıcı şifresi');
  else
    -- Replacing rather than adding, so an old password cannot linger in Vault
    -- after the clinic has rotated it.
    perform vault.update_secret(existing, p_password, secret_name,
                                'Klinik SMS sağlayıcı şifresi');
  end if;

  insert into public.clinic_sms_settings
    (clinic_id, provider, username, sender, password_secret_id, updated_by)
  values (actor_clinic, p_provider, btrim(p_username), btrim(p_sender), existing, actor)
  on conflict (clinic_id) do update
  set provider = excluded.provider,
      username = excluded.username,
      sender = excluded.sender,
      password_secret_id = excluded.password_secret_id,
      updated_by = excluded.updated_by,
      updated_at = now();
end;
$$;

-- ---------------------------------------------------------------------------
-- B10 · concurrent exports of one patient got the same report number
--
-- The number printed on a PDF report is the export's position in that
-- patient's audit trail, computed as count(*) + 1 without a lock. Five
-- simultaneous exports all read the same count: 11 of 15 attempts gave all
-- five the number -R01.
--
-- The report number is how a printed sheet is traced back to the audit row
-- that authorised it, so duplicates defeat the point of logging the export at
-- all. Locked per patient, the same way patients_assign_number already
-- allocates patient numbers.
-- ---------------------------------------------------------------------------
create or replace function public.log_patient_export(
  p_patient_id uuid,
  p_include_financials boolean
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid;
  actor_clinic uuid;
  actor_role text;
  sequence_no int;
begin
  actor := public.current_profile_id();
  actor_clinic := public.current_clinic_id();
  actor_role := public.current_profile_role();

  if actor is null or actor_clinic is null then
    raise exception 'Oturum bulunamadı.';
  end if;

  -- Reception does not export patient histories (docs/03 § 4).
  if actor_role not in ('admin', 'therapist') then
    raise exception 'Bu rol hasta raporu dışa aktaramaz.';
  end if;

  if not public.can_access_patient(p_patient_id) then
    raise exception 'Hasta bulunamadı.';
  end if;

  -- Serialises per patient; concurrent exports queue rather than share a number.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('patient_export:' || p_patient_id::text, 0)
  );

  select count(*) + 1
  into sequence_no
  from public.audit_logs a
  where a.action = 'export' and a.entity = 'patients' and a.entity_id = p_patient_id;

  insert into public.audit_logs (clinic_id, actor_id, action, entity, entity_id, meta)
  values (actor_clinic, actor, 'export', 'patients', p_patient_id,
          jsonb_build_object(
            'source', 'pdf_report',
            'include_financials', p_include_financials,
            'sequence', sequence_no
          ));

  return public.patient_display_no(p_patient_id) || '-R' || lpad(sequence_no::text, 2, '0');
end;
$$;
