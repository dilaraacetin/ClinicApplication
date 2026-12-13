-- Model B: a clinic may send through its own SMS account instead of the
-- central one (Model A, the default).
--
-- The provider password must not be readable by anyone, including the admin
-- who entered it: it is stored encrypted in Vault, the table keeps only the
-- secret id, and the one decrypting function is granted to the service role.

create table public.clinic_sms_settings (
  clinic_id uuid primary key references public.clinics (id) on delete cascade,
  provider text not null check (provider in ('netgsm', 'iletimerkezi')),
  username text not null,
  -- The registered sender title; providers cap this at 11 characters.
  sender text not null,
  -- Vault secret id; the password itself is not stored here.
  password_secret_id uuid not null,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null
);

alter table public.clinic_sms_settings enable row level security;

-- No policy: even SELECT would expose the username and secret id. Screens use
-- `clinic_sms_status()`; writes go through `set_clinic_sms_credentials`.
revoke all on public.clinic_sms_settings from anon, authenticated;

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
-- What the admin's screen may read: everything except the password.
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
-- The only place the password is decrypted; service role only. A clinic with
-- no row gets nothing back and the sender uses the central account.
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
