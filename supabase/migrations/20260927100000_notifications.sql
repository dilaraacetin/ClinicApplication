-- ===========================================================================
-- Notifications: the in-app centre, and the generic push that wakes it up
-- (docs/05 § 2)
--
-- THE RULE THIS FILE EXISTS TO ENFORCE
--
-- A push notification travels through APNs and FCM, which are Apple's and
-- Google's servers, outside Türkiye. So a push may carry NO patient name, no
-- diagnosis, no health data — nothing but "something changed, come and look".
--
-- That is not left to whoever writes the next trigger to remember. The text a
-- push may contain is a COLUMN in `notification_types`, one fixed sentence per
-- type, and the sender reads it from there. `queue_notification` has no
-- parameter that reaches the push at all: its title and body go into the
-- `notifications` row, which never leaves our own server and sits behind RLS.
-- To leak a patient name into a push you would have to edit the catalogue, and
-- a pgTAP test reads every row of it.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- The catalogue (docs/05 § 2, "Bildirim kataloğu")
--
-- Reference data, so it lives in the migration rather than the seed: the
-- triggers below have foreign keys into it.
-- ---------------------------------------------------------------------------
create table public.notification_types (
  type text primary key,
  -- Who this kind of notification is for. Drives the preferences screen.
  audience text not null check (audience in ('therapist', 'admin')),
  -- THE ONLY TEXT THAT MAY LEAVE THE COUNTRY. Fixed per type, never composed.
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
-- Keyed on the auth user, not the profile: a token belongs to a device someone
-- signed in on. Notifications below are keyed on the profile, which is the
-- clinic identity — the two are deliberately different things.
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
-- This is where the detail lives — including the patient's name. It is on our
-- own server, behind RLS, and only the recipient can read it.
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
  -- Queue bookkeeping. Null means the push has not been attempted yet; the
  -- sender drains these. A row whose push fails is still readable in the app,
  -- which is the point of separating the two.
  pushed_at timestamptz,
  /*
   * Lets a generator say "this one, once". The note reminder keys on the
   * appointment, the morning summary on the day. Without it, a cron run that
   * fires twice would nag twice.
   */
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
-- Preferences — a missing row means "on" (docs/05 § 2)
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

-- The catalogue is labels and generic sentences; every role reads it to render
-- the preferences screen.
create policy notification_types_select on public.notification_types
  for select to authenticated using (true);

-- A device token is the caller's own, on the device in their hand.
create policy device_tokens_all on public.device_tokens
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- Yours and nobody else's — not even an admin reads a therapist's notifications.
create policy notifications_select on public.notifications
  for select to authenticated
  using (recipient_id = public.current_profile_id());

-- Marking something read is the only change a client may make; the trigger
-- below is what limits it to that column.
create policy notifications_update on public.notifications
  for update to authenticated
  using (recipient_id = public.current_profile_id())
  with check (recipient_id = public.current_profile_id());

-- No insert policy: rows arrive from triggers and the sender, under the
-- service role. A client cannot write itself, or anyone else, a notification.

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

  -- Everything except read_at must survive untouched: the body is the record
  -- of what happened, not a note the recipient can rewrite.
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
-- Every trigger and every cron generator goes through here, so the preference
-- check and the clinic lookup exist in exactly one place.
--
-- Note what this function does NOT take: anything that reaches a push. The
-- title and body it is given describe what happened, in full, for the in-app
-- centre. What gets pushed is `notification_types.push_body`, which the caller
-- cannot influence.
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

  -- Someone who has left the clinic is not notified about it.
  if recipient_clinic is null then
    return null;
  end if;

  -- A missing preference row means the type is on (docs/05 § 2).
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
  -- The dedupe index turns a repeated generator run into a no-op rather than
  -- an error.
  on conflict do nothing
  returning id into new_id;

  return new_id;
end;
$$;

grant execute on function public.queue_notification(uuid, text, text, text, text, text)
  to service_role;

-- ---------------------------------------------------------------------------
-- Reading your own centre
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
