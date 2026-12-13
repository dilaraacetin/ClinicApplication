-- ===========================================================================
-- Team management: inviting an employee, and retiring one
--
-- The rules (who may invite or deactivate, what gets audited) live here, so
-- they are testable with pgTAP and no caller can bypass them. The edge functions
-- do only what SQL cannot: create the auth user, send the e-mail, ban sign-in.
-- ===========================================================================

alter table public.profiles
  -- Null for accounts created at install time.
  add column invited_at timestamptz,
  -- Set when the employee first confirms their e-mail; until then the row is
  -- an outstanding invitation.
  add column activated_at timestamptz,
  add column deactivated_at timestamptz;

-- Existing active accounts count as activated.
update public.profiles
set activated_at = created_at
where is_active;

-- ---------------------------------------------------------------------------
-- `is_active` and `deactivated_at` must agree
--
-- Kept in step here regardless of which path writes the row.
-- ---------------------------------------------------------------------------
create or replace function public.profiles_stamp_deactivation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.is_active is distinct from old.is_active then
    new.deactivated_at := case when new.is_active then null else now() end;
  end if;
  return new;
end;
$$;

create trigger profiles_stamp_deactivation_trigger
  before update of is_active on public.profiles
  for each row execute function public.profiles_stamp_deactivation();

-- ---------------------------------------------------------------------------
-- An employee edits their own name, and nothing else
--
-- RLS cannot restrict columns, so a trigger does; otherwise the self-update
-- policy would let anyone promote themselves to admin.
-- ---------------------------------------------------------------------------
create or replace function public.profiles_restrict_self_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- The service role acts for an admin through the RPCs below, which check
  -- permissions themselves.
  if current_setting('role', true) = 'service_role' or public.is_admin() then
    -- Even an admin does not move a colleague to another clinic.
    if new.clinic_id is distinct from old.clinic_id then
      raise exception 'Bir çalışan başka kliniğe taşınamaz.' using errcode = '42501';
    end if;
    return new;
  end if;

  if new.role is distinct from old.role
    or new.is_active is distinct from old.is_active
    or new.clinic_id is distinct from old.clinic_id
    or new.employment_type is distinct from old.employment_type
    or new.user_id is distinct from old.user_id
  then
    raise exception 'Yalnızca kendi adınızı ve unvanınızı güncelleyebilirsiniz.'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

create trigger profiles_restrict_self_update_trigger
  before update on public.profiles
  for each row execute function public.profiles_restrict_self_update();

-- An employee may edit their own profile; the trigger above limits the columns.
create policy profiles_update_self on public.profiles
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- `activated_at` — set when the invitation is actually accepted
--
-- Only the auth system sees the e-mail confirmation, so a trigger on
-- auth.users stamps it.
-- ---------------------------------------------------------------------------
create or replace function public.profiles_mark_activated()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.email_confirmed_at is null and new.email_confirmed_at is not null then
    update public.profiles p
    set activated_at = coalesce(p.activated_at, new.email_confirmed_at)
    where p.user_id = new.id;
  end if;
  return new;
end;
$$;

create trigger profiles_mark_activated_trigger
  after update of email_confirmed_at on auth.users
  for each row execute function public.profiles_mark_activated();

-- ---------------------------------------------------------------------------
-- Inviting: the database half
--
-- Called after the edge function has created the auth user and sent the
-- e-mail: checks the caller is an admin, then writes the profile, the weekly
-- schedule and the audit entry.
-- ---------------------------------------------------------------------------
create or replace function public.admin_invite_employee(
  p_actor uuid,
  p_user_id uuid,
  p_full_name text,
  p_role text,
  p_title text,
  p_employment_type text,
  -- [{"weekday":1,"starts_at":"09:00","ends_at":"18:00"}, …]
  p_schedule jsonb default '[]'::jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_clinic uuid;
  new_profile uuid;
begin
  select p.clinic_id into actor_clinic
  from public.profiles p
  where p.id = p_actor and p.role = 'admin' and p.is_active;

  if actor_clinic is null then
    raise exception 'Bu işlem için yönetici yetkisi gerekir.' using errcode = '42501';
  end if;

  insert into public.profiles
    (clinic_id, user_id, full_name, role, title, employment_type, invited_at)
  values
    (actor_clinic, p_user_id, p_full_name, p_role, nullif(p_title, ''),
     coalesce(nullif(p_employment_type, ''), 'full_time'), now())
  returning id into new_profile;

  -- Only therapists get a schedule; one passed for another role is ignored.
  if p_role = 'therapist' then
    insert into public.work_schedules (clinic_id, therapist_id, weekday, starts_at, ends_at)
    select
      actor_clinic,
      new_profile,
      (row ->> 'weekday')::int,
      (row ->> 'starts_at')::time,
      (row ->> 'ends_at')::time
    from jsonb_array_elements(coalesce(p_schedule, '[]'::jsonb)) as row;
  end if;

  insert into public.audit_logs (clinic_id, actor_id, action, entity, entity_id, meta)
  values (actor_clinic, p_actor, 'insert', 'profiles', new_profile,
          jsonb_build_object('source', 'invite_employee', 'role', p_role));

  return new_profile;
end;
$$;

-- ---------------------------------------------------------------------------
-- Looking an address up before inviting it
--
-- Tells apart an unknown address, an outstanding invitation and an existing
-- colleague. PostgREST cannot reach auth.users, so this narrow function
-- answers instead of exposing it.
-- ---------------------------------------------------------------------------
create or replace function public.profile_by_email(p_email text)
returns table (profile_id uuid, clinic_id uuid, activated_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, p.clinic_id, p.activated_at
  from auth.users u
  join public.profiles p on p.user_id = u.id
  where lower(u.email) = lower(p_email);
$$;

revoke all on function public.profile_by_email(text) from public, authenticated, anon;
grant execute on function public.profile_by_email(text) to service_role;

-- ---------------------------------------------------------------------------
-- The team list shows e-mail addresses
--
-- `profiles` does not store the address; auth.users owns it. This reads it
-- back for the admin's own clinic only.
-- ---------------------------------------------------------------------------
create or replace function public.employee_emails()
returns table (profile_id uuid, email text)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, u.email::text
  from public.profiles p
  join auth.users u on u.id = p.user_id
  where p.clinic_id = public.current_clinic_id()
    and public.is_admin();
$$;

grant execute on function public.employee_emails() to authenticated;

-- ---------------------------------------------------------------------------
-- Re-inviting: an invitation that was never accepted may be sent again
-- ---------------------------------------------------------------------------
create or replace function public.admin_reinvite_employee(p_actor uuid, p_profile_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_clinic uuid;
  target_user uuid;
begin
  select p.clinic_id into actor_clinic
  from public.profiles p
  where p.id = p_actor and p.role = 'admin' and p.is_active;

  if actor_clinic is null then
    raise exception 'Bu işlem için yönetici yetkisi gerekir.' using errcode = '42501';
  end if;

  select p.user_id into target_user
  from public.profiles p
  where p.id = p_profile_id
    and p.clinic_id = actor_clinic
    and p.activated_at is null;

  if target_user is null then
    raise exception 'Yeniden davet edilebilecek bir kayıt bulunamadı.' using errcode = '42501';
  end if;

  update public.profiles set invited_at = now() where id = p_profile_id;

  insert into public.audit_logs (clinic_id, actor_id, action, entity, entity_id, meta)
  values (actor_clinic, p_actor, 'update', 'profiles', p_profile_id,
          jsonb_build_object('source', 'reinvite_employee'));

  return target_user;
end;
$$;

-- ---------------------------------------------------------------------------
-- Retiring an employee, and bringing one back
--
-- The account is never deleted: notes, overtime and the audit trail remain as
-- a record of work done. Future appointments are not cancelled; they are
-- counted and returned so the admin can reassign them.
-- ---------------------------------------------------------------------------
create or replace function public.admin_set_employee_status(
  p_actor uuid,
  p_profile_id uuid,
  p_active boolean
)
returns table (user_id uuid, future_appointments int)
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_clinic uuid;
  target public.profiles;
begin
  select p.clinic_id into actor_clinic
  from public.profiles p
  where p.id = p_actor and p.role = 'admin' and p.is_active;

  if actor_clinic is null then
    raise exception 'Bu işlem için yönetici yetkisi gerekir.' using errcode = '42501';
  end if;

  if p_actor = p_profile_id and not p_active then
    raise exception 'Kendi hesabınızı pasife alamazsınız.' using errcode = '23514';
  end if;

  select * into target
  from public.profiles p
  where p.id = p_profile_id and p.clinic_id = actor_clinic;

  if target.id is null then
    raise exception 'Çalışan bulunamadı.' using errcode = '42501';
  end if;

  -- The last-admin rule is enforced by profiles_require_admin_trigger, which
  -- also covers demotion via a role change.
  update public.profiles p
  set is_active = p_active
  where p.id = p_profile_id;

  insert into public.audit_logs (clinic_id, actor_id, action, entity, entity_id, meta)
  values (actor_clinic, p_actor, 'update', 'profiles', p_profile_id,
          jsonb_build_object(
            'source', case when p_active then 'reactivate_employee' else 'deactivate_employee' end,
            'active', p_active
          ));

  return query
  select
    target.user_id,
    (select count(*)::int
     from public.appointments a
     where a.therapist_id = p_profile_id
       and a.starts_at > now()
       and a.status <> 'cancelled');
end;
$$;

-- These take the acting admin as a parameter, so only the service role may
-- call them; a client cannot name someone else as the actor.
revoke all on function public.admin_invite_employee(uuid, uuid, text, text, text, text, jsonb) from public, authenticated, anon;
revoke all on function public.admin_reinvite_employee(uuid, uuid) from public, authenticated, anon;
revoke all on function public.admin_set_employee_status(uuid, uuid, boolean) from public, authenticated, anon;

grant execute on function public.admin_invite_employee(uuid, uuid, text, text, text, text, jsonb) to service_role;
grant execute on function public.admin_reinvite_employee(uuid, uuid) to service_role;
grant execute on function public.admin_set_employee_status(uuid, uuid, boolean) to service_role;

-- ---------------------------------------------------------------------------
-- `is_active` moves only through admin_set_employee_status
--
-- A direct update would skip the sign-in ban, which only the edge function can
-- apply in the auth system.
-- ---------------------------------------------------------------------------
create or replace function public.profiles_guard_active_column()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.is_active is distinct from old.is_active
     and current_setting('role', true) <> 'service_role'
  then
    raise exception
      'Çalışan durumu yalnızca Ekip yönetimi üzerinden değiştirilebilir.'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger profiles_guard_active_column_trigger
  before update of is_active on public.profiles
  for each row execute function public.profiles_guard_active_column();

-- ---------------------------------------------------------------------------
-- A clinic always keeps at least one active admin
--
-- The last admin can be lost by deactivation or by demotion. Checking the
-- clinic after the change catches both, including on one's own account.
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

create trigger profiles_require_admin_trigger
  after update of role, is_active on public.profiles
  for each row execute function public.profiles_require_admin();

-- audit_write is deliberately not attached to profiles: the service role has no
-- profile to attribute a write to, so the RPCs above log with the real actor.
comment on column public.profiles.activated_at is
  'Set by profiles_mark_activated_trigger when the invited user confirms their e-mail. Null means the invitation is still outstanding.';
