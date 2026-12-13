-- ===========================================================================
-- Notifications: the in-app centre, and the generic push that points to it
--
-- A push travels through APNs/FCM, outside Türkiye, so it may carry no patient
-- name or health data. Push text is a fixed sentence per type in
-- `notification_types`; `queue_notification` has no parameter that reaches the
-- push. Its title and body go only into the RLS-protected `notifications` row.
-- A pgTAP test checks every catalogue row.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- The catalogue
--
-- Reference data, so it lives in the migration rather than the seed: other
-- tables have foreign keys into it.
-- ---------------------------------------------------------------------------
create table public.notification_types (
  type text primary key,
  -- Who this type is for; drives the preferences screen.
  audience text not null check (audience in ('therapist', 'admin')),
  -- The only text sent in a push. Fixed per type, never composed.
  push_title text not null default 'KlinikApp',
  push_body text not null,
  -- Shown on Settings > Notifications.
  label text not null,
  description text not null,
  sort_order int not null
);

insert into public.notification_types
  (type, audience, push_body, label, description, sort_order)
values
  ('appointment_assigned', 'therapist',
   'Programınıza yeni randevu eklendi.',
   'Yeni randevu',
   'Adınıza bir randevu oluşturulduğunda haber verilir.', 1),
  ('appointment_changed', 'therapist',
   'Programınızda değişiklik var.',
   'Randevu değişikliği',
   'Randevunuz taşındığında ya da iptal edildiğinde haber verilir.', 2),
  ('daily_agenda', 'therapist',
   'Bugünkü programınız hazır.',
   'Sabah özeti',
   'Her sabah 07:30''da o günkü seans sayınız.', 3),
  ('note_missing', 'therapist',
   'Yazılmayı bekleyen seans notu var.',
   'Seans notu hatırlatması',
   'Seans bitiminden iki saat sonra notu hâlâ yazılmamışsa hatırlatılır.', 4),
  ('overtime_approved', 'therapist',
   'Mesai kaydınız sonuçlandı.',
   'Mesai sonucu',
   'Ekstra mesai kaydınız onaylandığında ya da reddedildiğinde haber verilir.', 5),
  ('overtime_pending', 'admin',
   'Onay bekleyen mesai var.',
   'Mesai onayı',
   'Yeni bir ekstra mesai kaydı oluştuğunda haber verilir.', 6),
  ('appointment_cancelled', 'admin',
   'Bir randevu iptal edildi.',
   'Randevu iptali',
   'Herhangi bir randevu iptal edildiğinde ya da hasta gelmediğinde haber verilir.', 7),
  ('daily_summary', 'admin',
   'Günün özeti hazır.',
   'Akşam özeti',
   'Her akşam 20:00''de seans, iptal ve tahsilat özeti.', 8);

-- ---------------------------------------------------------------------------
-- Devices
--
-- Keyed on the auth user, since a token belongs to a signed-in device.
-- Notifications are keyed on the profile (the clinic identity).
-- ---------------------------------------------------------------------------
create table public.device_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  expo_push_token text not null unique,
  platform text not null check (platform in ('ios', 'android')),
  last_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index device_tokens_user_idx on public.device_tokens (user_id);

-- ---------------------------------------------------------------------------
-- The notification centre
--
-- Holds the full detail, including patient names; stays on the server, behind
-- RLS, readable only by the recipient.
-- ---------------------------------------------------------------------------
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics (id) on delete cascade,
  recipient_id uuid not null references public.profiles (id) on delete cascade,
  type text not null references public.notification_types (type),
  title text not null,
  body text not null,
  -- Route to open, e.g. `/session-note/<id>`.
  deep_link text,
  read_at timestamptz,
  -- Null means the push has not been attempted yet. A row whose push fails is
  -- still readable in the app.
  pushed_at timestamptz,
  -- Makes a generator idempotent (e.g. the note reminder keys on the
  -- appointment, the morning summary on the day).
  dedupe_key text,
  created_at timestamptz not null default now()
);

create index notifications_recipient_idx
  on public.notifications (recipient_id, created_at desc);
create index notifications_unread_idx
  on public.notifications (recipient_id) where read_at is null;
create index notifications_pending_push_idx
  on public.notifications (created_at) where pushed_at is null;
create unique index notifications_dedupe_idx
  on public.notifications (recipient_id, type, dedupe_key)
  where dedupe_key is not null;

-- ---------------------------------------------------------------------------
-- Preferences — a missing row means "on"
-- ---------------------------------------------------------------------------
create table public.notification_preferences (
  profile_id uuid not null references public.profiles (id) on delete cascade,
  type text not null references public.notification_types (type) on delete cascade,
  enabled boolean not null default true,
  updated_at timestamptz not null default now(),
  primary key (profile_id, type)
);

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
alter table public.notification_types enable row level security;
alter table public.device_tokens enable row level security;
alter table public.notifications enable row level security;
alter table public.notification_preferences enable row level security;

-- The catalogue holds only labels and generic sentences; every role reads it
-- for the preferences screen.
create policy notification_types_select on public.notification_types
  for select to authenticated using (true);

-- A user manages only their own device tokens.
create policy device_tokens_all on public.device_tokens
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- Only the recipient reads a notification; admins included.
create policy notifications_select on public.notifications
  for select to authenticated
  using (recipient_id = public.current_profile_id());

-- Marking read is the only change a client may make; the trigger below limits
-- it to that column.
create policy notifications_update on public.notifications
  for update to authenticated
  using (recipient_id = public.current_profile_id())
  with check (recipient_id = public.current_profile_id());

-- No insert policy: rows come from triggers and the service role, so a client
-- cannot create a notification.

create policy notification_preferences_all on public.notification_preferences
  for all to authenticated
  using (profile_id = public.current_profile_id())
  with check (profile_id = public.current_profile_id());

create or replace function public.notifications_restrict_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_setting('role', true) = 'service_role' then
    return new;
  end if;

  -- Only read_at may change; the content is a record of what happened.
  if new.id is distinct from old.id
    or new.clinic_id is distinct from old.clinic_id
    or new.recipient_id is distinct from old.recipient_id
    or new.type is distinct from old.type
    or new.title is distinct from old.title
    or new.body is distinct from old.body
    or new.deep_link is distinct from old.deep_link
    or new.dedupe_key is distinct from old.dedupe_key
    or new.created_at is distinct from old.created_at
  then
    raise exception 'Bildirimde yalnızca okundu bilgisi değiştirilebilir.'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

create trigger notifications_restrict_update_trigger
  before update on public.notifications
  for each row execute function public.notifications_restrict_update();

-- ---------------------------------------------------------------------------
-- Producing a notification
--
-- Every trigger and cron generator goes through here, so the preference check
-- and clinic lookup live in one place. Title and body are for the in-app centre
-- only; the push uses `notification_types.push_body`.
-- ---------------------------------------------------------------------------
create or replace function public.queue_notification(
  p_recipient uuid,
  p_type text,
  p_title text,
  p_body text,
  p_deep_link text default null,
  p_dedupe_key text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  recipient_clinic uuid;
  new_id uuid;
begin
  select p.clinic_id into recipient_clinic
  from public.profiles p
  where p.id = p_recipient and p.is_active;

  -- Inactive employees are not notified.
  if recipient_clinic is null then
    return null;
  end if;

  -- A missing preference row means the type is on.
  if exists (
    select 1 from public.notification_preferences np
    where np.profile_id = p_recipient and np.type = p_type and not np.enabled
  ) then
    return null;
  end if;

  insert into public.notifications
    (clinic_id, recipient_id, type, title, body, deep_link, dedupe_key)
  values
    (recipient_clinic, p_recipient, p_type, p_title, p_body, p_deep_link, p_dedupe_key)
  -- The dedupe index makes a repeated generator run a no-op.
  on conflict do nothing
  returning id into new_id;

  return new_id;
end;
$$;

grant execute on function public.queue_notification(uuid, text, text, text, text, text)
  to service_role;

-- ---------------------------------------------------------------------------
-- Reading one's own notifications
-- ---------------------------------------------------------------------------
create or replace function public.unread_notification_count()
returns int
language sql
stable
set search_path = public, extensions
as $$
  select count(*)::int
  from public.notifications n
  where n.recipient_id = public.current_profile_id() and n.read_at is null;
$$;

grant execute on function public.unread_notification_count() to authenticated;

create or replace function public.mark_all_notifications_read()
returns int
language plpgsql
set search_path = public, extensions
as $$
declare
  affected int;
begin
  update public.notifications n
  set read_at = now()
  where n.recipient_id = public.current_profile_id() and n.read_at is null;

  get diagnostics affected = row_count;
  return affected;
end;
$$;

grant execute on function public.mark_all_notifications_read() to authenticated;
