-- Model B: a clinic may use its own SMS account (docs/01-BACKEND.md § 6).
--
-- The default stays Model A — one central account, the cost inside the
-- subscription. A clinic that would rather bill its own Netgsm account enters
-- its credentials in Settings, and from then on its reminders go out through
-- them.
--
-- THE PASSWORD IS THE WHOLE PROBLEM HERE.
--
-- It is a credential belonging to someone else, and this application has no
-- business being able to show it to anyone — including the admin who typed it,
-- including a developer reading the table. So:
--
--   * it is stored in Vault, encrypted, never in a column of our own;
--   * the table keeps the secret's id, which is useless without the key;
--   * the only function that decrypts it is granted to the service role, which
--     is the sender and never the app;
--   * what the admin's screen can read back is "configured, as this username,
--     with this sender title" — never the secret.

create table public.clinic_sms_settings (
  clinic_id uuid primary key references public.clinics (id) on delete cascade,
  provider text not null check (provider in ('netgsm', 'iletimerkezi')),
  username text not null,
  -- The registered sender title; providers cap this at 11 characters.
  sender text not null,
  -- A Vault secret id. The password itself is not in this table and cannot be
  -- reconstructed from it.
  password_secret_id uuid not null,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null
);

alter table public.clinic_sms_settings enable row level security;

-- Deliberately no policy at all.
--
-- Even a SELECT would hand out the username and the secret id, and there is no
-- reason for a client to read this table directly when `clinic_sms_status()`
-- answers the only question a screen has. Writes go through
-- `set_clinic_sms_credentials`, which is where the Vault call lives.
revoke all on public.clinic_sms_settings from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Storing them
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

grant execute on function public.set_clinic_sms_credentials(text, text, text, text)
  to authenticated;

create or replace function public.clear_clinic_sms_credentials()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_clinic uuid;
  secret uuid;
begin
  actor_clinic := public.current_clinic_id();
  if actor_clinic is null or not public.is_admin() then
    raise exception 'Bu işlem için yönetici yetkisi gerekir.' using errcode = '42501';
  end if;

  select s.password_secret_id into secret
  from public.clinic_sms_settings s where s.clinic_id = actor_clinic;

  delete from public.clinic_sms_settings where clinic_id = actor_clinic;

  if secret is not null then
    delete from vault.secrets where id = secret;
  end if;
end;
$$;

grant execute on function public.clear_clinic_sms_credentials() to authenticated;

-- ---------------------------------------------------------------------------
-- What a screen may know
--
-- Everything except the password. An admin can see that an account is set, as
-- whom, and under which sender title — enough to recognise a mistake, and not
-- enough to walk away with the credential.
-- ---------------------------------------------------------------------------
create or replace function public.clinic_sms_status()
returns table (configured boolean, provider text, username text, sender text, updated_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select
    s.clinic_id is not null,
    s.provider,
    s.username,
    s.sender,
    s.updated_at
  from (select 1) as _
  left join public.clinic_sms_settings s
    on s.clinic_id = public.current_clinic_id()
  where public.is_admin();
$$;

grant execute on function public.clinic_sms_status() to authenticated;

-- ---------------------------------------------------------------------------
-- What the sender may know
--
-- The only place the password is decrypted, and the service role is the only
-- caller. A clinic with no row here gets nothing back, and the sender falls
-- through to the central account — which is Model A.
-- ---------------------------------------------------------------------------
create or replace function public.clinic_sms_config(p_clinic uuid)
returns table (provider text, username text, password text, sender text)
language sql
stable
security definer
set search_path = ''
as $$
  select s.provider, s.username, v.decrypted_secret, s.sender
  from public.clinic_sms_settings s
  join vault.decrypted_secrets v on v.id = s.password_secret_id
  where s.clinic_id = p_clinic;
$$;

revoke execute on function public.clinic_sms_config(uuid) from public, anon, authenticated;
grant execute on function public.clinic_sms_config(uuid) to service_role;
