-- Concurrency and grant fixes: rules that held for one caller at a time are
-- serialised with per-key advisory locks, and two service-only functions lose
-- their default PUBLIC execute grant.

-- ---------------------------------------------------------------------------
-- Service-only functions must not be callable by clients.
--
-- PostgreSQL grants EXECUTE to PUBLIC on every new function, so granting to
-- service_role alone leaves `anon` and `authenticated` able to call it. Open
-- queue_notification would let anyone push arbitrary text to any staff member.
-- sms_usage takes a clinic id as a parameter, so unlike session-scoped functions
-- (which return nothing when current_clinic_id() is null) it has no floor.
-- notifications_test.sql checks the whole schema for this.
-- ---------------------------------------------------------------------------
revoke execute on function public.queue_notification(uuid, text, text, text, text, text)
  from public, anon, authenticated;

revoke execute on function public.sms_usage(uuid)
  from public, anon, authenticated;

-- The notification triggers and my_sms_usage() call these as the security
-- definer owner and are unaffected.

-- ---------------------------------------------------------------------------
-- A clinic must keep at least one active admin, even when two admins demote
-- each other concurrently. Without a lock both counts can run before either
-- commits and both pass, leaving zero admins.
--
-- The lock is per clinic and taken only when an admin is being demoted.
-- Relies on READ COMMITTED (PostgREST's level): the count after the lock takes
-- a fresh snapshot. Under REPEATABLE READ the lock would not help.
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
    -- A concurrent demotion queues here, then counts the committed result.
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
-- The variable is not named `secret`: that collides with vault.secrets.secret
-- and makes the delete fail with 42702 (ambiguous column). PL/pgSQL only parses
-- a statement when it first runs, so the error appears only when a password is
-- actually stored; team_and_settings_test.sql stores one first.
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
-- Two first-time saves could both miss the Vault secret and both create it;
-- the second then fails on the unique secret name. A per-clinic lock makes the
-- second call wait, find the secret and take the update branch.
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

  -- Taken before the lookup so it covers both the lookup and the create.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('clinic_sms:' || actor_clinic::text, 0)
  );

  -- Look the secret up by name, not by the id in clinic_sms_settings: if the
  -- two drift apart, creating a secret whose name exists fails permanently.
  select v.id into existing from vault.secrets v where v.name = secret_name;

  if existing is null then
    existing := vault.create_secret(p_password, secret_name, 'Klinik SMS sağlayıcı şifresi');
  else
    -- Update in place so a rotated password does not linger in Vault.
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
-- The report number (count(*) + 1 over the patient's exports) traces a printed
-- PDF back to its audit row, so it must be unique. Concurrent exports would
-- read the same count; a per-patient lock serialises them, as
-- patients_assign_number does for patient numbers.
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

  -- Reception does not export patient histories.
  if actor_role not in ('admin', 'therapist') then
    raise exception 'Bu rol hasta raporu dışa aktaramaz.';
  end if;

  if not public.can_access_patient(p_patient_id) then
    raise exception 'Hasta bulunamadı.';
  end if;

  -- Concurrent exports queue rather than share a number.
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
