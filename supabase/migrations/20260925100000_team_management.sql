-- ===========================================================================
-- Team management: inviting an employee, and retiring one (docs/04 § 2)
--
-- Until now accounts were created by hand at install time. The clinic manages
-- its own team from here on.
--
-- Everything that has a RULE lives in this file rather than in the edge
-- functions: who may invite, who may be deactivated, what gets audited. The
-- edge functions own only what SQL cannot do — creating the auth user, sending
-- the invitation e-mail and banning a sign-in. That split is deliberate: the
-- rules are then testable with pgTAP, and a second caller cannot bypass them.
-- ===========================================================================

alter table public.profiles
  -- Invitation sent; null for the accounts created at install time.
  add column invited_at timestamptz,
  -- Filled the first time the employee confirms their e-mail and sets a
  -- password. Until then the row is an invitation, not a colleague.
  add column activated_at timestamptz,
  add column deactivated_at timestamptz;

-- The accounts that already exist are people who have been working here.
update public.profiles
set activated_at = created_at
where is_active;

-- ---------------------------------------------------------------------------
-- `is_active` and `deactivated_at` must agree
--
-- Two columns saying the same thing drift apart. This keeps them in step no
-- matter which path writes the row.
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
-- RLS grants or refuses a whole row, so "only these columns" has to be a
-- trigger. Without it, adding a self-update policy would let anyone promote
-- themselves to admin.
-- ---------------------------------------------------------------------------
create or replace function public.profiles_restrict_self_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- The service role acts on behalf of an admin through the RPCs below, which
  -- do their own checking.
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

-- An employee may fix their own name; the trigger above decides what "own
-- profile" is allowed to mean.
create policy profiles_update_self on public.profiles
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- `activated_at` — set when the invitation is actually accepted
--
-- The edge function cannot know when that happens; it is the auth system that
-- finds out. Confirming the e-mail is the moment an invitation becomes a
-- working account.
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
-- The edge function has already created the auth user and sent the e-mail.
-- What is left is the profile, the weekly schedule and the audit entry — and
-- the check that the caller was entitled to any of it.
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

  -- A receptionist or admin has no weekly therapy schedule; passing one is not
  -- an error, it simply has nothing to attach to.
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
-- The edge function needs to tell three cases apart: unknown address, an
-- invitation still outstanding, and a colleague who already works here. Only
-- the auth schema knows the address, and PostgREST cannot reach it, so this
-- narrow function answers the question instead of exposing auth.users.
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
-- `profiles` deliberately does not store the address — auth.users owns it, and
-- two copies drift. But an admin looking at "Davetli" needs to see where the
-- invitation went, so this reads it back for their own clinic only.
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
-- The account is never deleted. Notes, overtime and the audit trail stay
-- exactly as they are — they are a record of work that was done, and a record
-- that disappears when someone leaves is not a record.
--
-- Future appointments are NOT cancelled either. They are counted and handed
-- back, so the manager can move them to another therapist deliberately.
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

  -- "The last admin cannot be deactivated" is NOT checked here. An actor who
  -- got this far is an active admin and is not the target, so from this
  -- function's point of view another admin always remains — the check would be
  -- unreachable. It also would not cover the real way to end up with no admin,
  -- which is demoting yourself on the roles screen. Both paths are caught by
  -- profiles_require_admin_trigger below.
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

-- These act on behalf of an admin whose identity is passed in, so they are the
-- service role's alone. A client presenting its own JWT cannot call them and
-- therefore cannot name someone else as the actor.
revoke all on function public.admin_invite_employee(uuid, uuid, text, text, text, text, jsonb) from public, authenticated, anon;
revoke all on function public.admin_reinvite_employee(uuid, uuid) from public, authenticated, anon;
revoke all on function public.admin_set_employee_status(uuid, uuid, boolean) from public, authenticated, anon;

grant execute on function public.admin_invite_employee(uuid, uuid, text, text, text, text, jsonb) to service_role;
grant execute on function public.admin_reinvite_employee(uuid, uuid) to service_role;
grant execute on function public.admin_set_employee_status(uuid, uuid, boolean) to service_role;

-- ---------------------------------------------------------------------------
-- `is_active` moves only through admin_set_employee_status
--
-- The Settings screen used to flip the column directly. That left the account
-- able to sign in — the ban lives in the auth system, which only the edge
-- function can reach — and skipped the last-admin check. Closing the direct
-- path is what makes those guarantees true rather than merely intended.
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
-- There are two ways to lose the last one: deactivating them, or demoting them
-- to therapist. The roles screen only ever prevented the second in its own UI.
-- Checking the clinic AFTER the change catches both, including the case an
-- admin does to their own account.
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

-- Inviting and retiring are personnel events; they belong in the same trail as
-- everything else. The RPCs above write a row of their own with the real actor
-- (the service role has no profile to attribute a write to), so the generic
-- trigger is deliberately NOT attached to profiles.
comment on column public.profiles.activated_at is
  'Set by profiles_mark_activated_trigger when the invited user confirms their e-mail. Null means the invitation is still outstanding.';
