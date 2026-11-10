# Edge Functions

| Function              | What only a server can do                                 |
| --------------------- | --------------------------------------------------------- |
| `send-reminders`      | Texts tomorrow's patients (nightly cron)                  |
| `send-notifications`  | Drains the push queue to Expo                             |
| `invite-employee`     | Creates an auth user and sends the invitation e-mail      |
| `set-employee-status` | Bans / unbans a sign-in when someone leaves or comes back |

## Checks

```bash
cd supabase/functions
deno check **/*.ts
deno lint
```

Both run in CI. They did not until 9 November 2026, which made these files the
only code in the repository that nothing typechecked: the mobile job's `tsc`
knows nothing about Deno, so a type error in the sender would have reached
production unnoticed.

**Formatting belongs to Prettier, not `deno fmt`.** The repository's root
Prettier config covers `supabase/functions/**/*.ts` along with everything else,
and these files pass it. `deno fmt` disagrees with Prettier on several of them,
so running it would reformat working code into a state the repository's own
`npm run format` then rejects. There is deliberately no `fmt` block in
`deno.json` and no `deno fmt` step in CI.

## send-reminders

The clinic's outgoing SMS — two jobs that are the same job with a different
list and a different sentence.

| Mode                       | What it sends                                             | When                           |
| -------------------------- | --------------------------------------------------------- | ------------------------------ |
| reminders (default)        | Tomorrow's patients, their appointment time               | 18:00, and 19:00 for the retry |
| `{"mode":"cancellations"}` | An appointment called off **after** its reminder went out | every 15 minutes, 09:00–19:00  |

A cancellation only goes to someone who was told about the appointment in the
first place. Otherwise the clinic's first ever message to a patient would be a
cancellation, and the message carries no name — a number that has changed hands
should not hand a stranger a patient's name along with their appointment.

### When a send fails

Failures used to be written to a table nobody reads. Now:

- the appointment is offered once more — the 19:00 run picks up exactly the
  failures, because a delivered reminder is excluded by a unique index;
- after **two** failed attempts it is given up on. One retry is a flaky
  network; three is an empty credit balance, and sending again buys the same
  error;
- the clinic's admins get a notification (`sms_failed`) carrying the count and
  the provider's own error — one per clinic per day, because when the account
  runs dry every message fails at once.

The retry limit lives in the database, not the crontab, so adding a third cron
line does not buy a third attempt.

```bash
# Locally
npm run db:start
npx supabase functions serve send-reminders

curl -X POST http://127.0.0.1:54321/functions/v1/send-reminders \
  -H "Authorization: Bearer <service role key>" \
  -H "Content-Type: application/json" \
  -d '{}'                      # or {"date":"2026-09-23"} to target a day
```

### The privacy rule

A reminder may contain the patient's name, the time and the clinic name.
**Never a diagnosis, a note or a therapist** — an SMS travels over a third
party's network.

That rule lives in the database, not in this function: `get_reminder_targets`
returns exactly those fields, so there is nothing sensitive here to leak by
mistake. A pgTAP test asserts the function's column list, so adding `diagnosis`
to it fails the build (`supabase/tests/sms_reminders_test.sql`).

### Message

```
Sayın {ad}, yarın {saat} randevunuz bulunmaktadır. {Klinik adı}
```

### Configuration

Set on the server, in `supabase/docker/.env`:

| Variable                                      | Meaning                                                |
| --------------------------------------------- | ------------------------------------------------------ |
| `KLINIK_SMS_PROVIDER`                         | `netgsm`, `iletimerkezi`, or unset for dry-run         |
| `KLINIK_SMS_API_URL`                          | Override the provider's endpoint (testing)             |
| `KLINIK_SMS_USERNAME` / `KLINIK_SMS_PASSWORD` | Provider credentials                                   |
| `KLINIK_SMS_SENDER`                           | Registered sender title (11 characters max)            |
| `KLINIK_TIMEZONE`                             | Which day "tomorrow" is; defaults to `Europe/Istanbul` |

The `KLINIK_` prefix is not decoration. Upstream's `.env.example` already uses
`SMS_PROVIDER` for GoTrue's phone-OTP provider, so the old names were one
careless edit away from the two configurations reading each other.

These variables reach the container through `docker-compose.klinikapp.yml`.
Upstream's `functions` service does not pass them, and the symptom of leaving
that alone is quiet: the sender falls through to dry-run and reports success.

**The default sends nothing.** A provider has to be chosen deliberately, so a
half-configured deployment cannot text real patients by accident. A dry run
logs every reminder as `skipped`, never `sent` — a `sent` row bars that
appointment from ever being texted again, so reporting one would quietly burn
the reminder for every appointment the dry run touched.

### Who does not get a reminder

| Not texted                             | Why                                                                                                                                                 |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Outside 09:00–20:00, clinic local time | The cron fires at 18:00; this guards a hand-run or a mis-entered crontab. Nothing is logged, so the next proper run still picks the appointment up. |
| A number that is not a Turkish mobile  | A landline costs money and reaches nobody. Logged as `skipped`, because the number needs fixing.                                                    |
| Already texted                         | One `sent` row per appointment, enforced by a unique index.                                                                                         |
| Cancelled, completed or no-show        | `get_reminder_targets` only looks at `planned`.                                                                                                     |

Quiet hours are judged against each clinic's own `clinics.timezone`, not the
server's and not one environment variable — so a second clinic in another zone
stays correct.

Only Turkish providers are used: the message carries a name and a phone number,
so it must not leave the country (docs/00-PROJE-GENEL.md § 2).

### Sending once

`sms_logs` has a unique index on `(appointment_id)` where `status = 'sent'`, and
`get_reminder_targets` skips appointments already texted. A cron run that fires
twice, or a retry after a timeout, does not text anyone a second time.

A failed attempt is logged as `failed` and does not block a retry the next
night.

### Logs

`sms_logs` records the masked number (`0532 *** ** 01`), the exact message and
the provider's answer. Only an admin can read it; nobody can write it from a
client, because rows arrive under the service role.

## invite-employee / set-employee-status

Team management (docs/04). Both are called by the app with the **admin's own
access token**, not the service role key — the key never leaves the server.

```bash
npx supabase functions serve

TOKEN=...   # an admin's access token

curl -X POST http://127.0.0.1:54321/functions/v1/invite-employee \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"full_name":"Ayşe Tan","email":"ayse@klinik.test","role":"therapist",
       "title":"Fizyoterapist","employment_type":"part_time",
       "schedule":[{"weekday":2,"starts_at":"10:00","ends_at":"19:00"}]}'

# Send an outstanding invitation again — profile id, no address needed.
curl -X POST http://127.0.0.1:54321/functions/v1/invite-employee \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"profile_id":"..."}'

curl -X POST http://127.0.0.1:54321/functions/v1/set-employee-status \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"profile_id":"...","active":false}'
```

### Where the rules live

Not here. These functions identify the caller and then hand their profile id
to `admin_invite_employee`, `admin_reinvite_employee` and
`admin_set_employee_status`. Those decide who may do what, keep a clinic from
losing its last admin, and write the audit entry in the same transaction as the
change — which is why `supabase/tests/team_management_test.sql` can assert all
of it.

The three functions are revoked from `authenticated`, so a client cannot call
them directly and name someone else as the actor.

### Configuration

| Variable              | Meaning                                                        |
| --------------------- | -------------------------------------------------------------- |
| `INVITE_REDIRECT_URL` | Where the invitation lands; default `klinikapp://set-password` |

Whatever it is set to must also appear in `[auth] additional_redirect_urls`
(supabase/config.toml). An unlisted URL is silently dropped and the link falls
back to `site_url`, which puts the new colleague on the login screen with no
password to log in with.

### Retiring someone never deletes anything

The profile is marked inactive and the sign-in is banned. Session notes,
overtime records and the audit trail stay exactly as they were — they are a
record of work that was done. Future appointments are not cancelled either;
the function returns how many there are so the manager can reassign them.

## send-notifications

Turns the rows in `notifications` into pushes (docs/05). Called by
`supabase/cron/send-notifications.sh` — every minute to drain, and on a
schedule for each generator.

```bash
npx supabase functions serve

SRK=...   # service role key

# Drain whatever the triggers wrote since the last tick
curl -X POST http://127.0.0.1:54321/functions/v1/send-notifications \
  -H "Authorization: Bearer $SRK" -H "Content-Type: application/json" -d '{}'

# Generate, then drain
curl -X POST http://127.0.0.1:54321/functions/v1/send-notifications \
  -H "Authorization: Bearer $SRK" -H "Content-Type: application/json" \
  -d '{"generate":"daily_agenda"}'      # or note_missing, daily_summary
```

### The privacy rule

A push goes through APNs and FCM, which are not in Türkiye. So the message may
carry no patient name, no diagnosis, nothing personal.

That is enforced by the shape of the code, not by remembering it:
`pending_push_notifications` does not return the notification's `title` or
`body`, so this function never holds the detailed text at all. What it sends is
`notification_types.push_body` — one fixed sentence per type — plus a route and
a row id in `data`. `supabase/tests/notifications_test.sql` reads the whole
catalogue and asserts no patient's name appears in it.

### Configuration

| Variable            | Meaning                                                |
| ------------------- | ------------------------------------------------------ |
| `EXPO_ACCESS_TOKEN` | Optional; required only if push security is enabled    |
| `EXPO_PUSH_URL`     | Overrides Expo's endpoint — for capturing it in a test |

### Failure is not fatal

A push that cannot be delivered is not an error worth failing the run for: the
notification is already in the centre, which is the copy that matters. A token
that answers `DeviceNotRegistered` is deleted, because a wiped phone will never
answer differently.

### The clinic allowance

`clinics.sms_daily_limit` (100) and `clinics.sms_monthly_limit` (2000) exist to
stop a loop, not to manage spend — a full day is about twenty reminders.

The cap is applied by `get_reminder_targets`, which simply does not return the
reminders past it. That is stronger than returning them with a flag: the thing
being guarded against is a bug in the sender, and a sender bug that ignores a
flag still sends.

A withheld reminder is **lost, not delayed** — the cron targets tomorrow, so
nothing looks at it again. The run therefore reports what the cap held back,
per clinic, in its response and as a `console.warn`:

```
send-reminders 2026-10-03: Denge Fizyoterapi SMS kotası doldu —
4 hatırlatma gönderilmedi (bugün 100/100, bu ay 340/2000)
```

Only `sent` and `failed` consume the allowance: both mean the provider was
called and may have billed. A `skipped` reminder never reached it.

### On message type — do not add Netgsm's `filter`

Netgsm's `filter` parameter is not a message-type flag. It switches on İYS
consent checking for **commercial** content: `11` to an individual, `12` to a
trader; absent means no İYS check.

An appointment reminder is a service message, so the parameter is deliberately
absent. Adding `filter=11` would run reminders through the commercial-consent
check and every patient who has not opted in to marketing would stop receiving
them. Classifying the message is the sender's own legal responsibility.

### Delivery reports

`status = 'sent'` only ever meant the provider accepted the message. A wrong
number, a disconnected line, a handset switched off for three days — all of
them look like success until somebody asks the network.

The answer lands in its own columns (`delivery_status`, `delivery_code`,
`delivery_detail`), never in `status`. `status` is what _we_ did and is
load-bearing: `sent` is what stops an appointment being texted twice, and
rewriting it with what the network said later would quietly re-open every
undelivered reminder for a second send.

Netgsm answers on `GET /sms/report` with `bulkid`, one message at a time
(`type=0`), in a space-separated line rather than JSON. The status codes come
from Netgsm's own package and are kept verbatim — `3` (bad number) and `15`
(blacklisted) call for completely different actions.

A message is asked about from fifteen minutes after sending until it is a week
old. Asking sooner always answers "waiting"; asking later is an API call about
an appointment that has already happened.

### Whose account pays — Model A and Model B

**Model A** is the default and needs no setup: one central account, configured
through `KLINIK_SMS_*`, billed to the subscription.

**Model B** is a clinic that entered its own provider credentials in
Settings > SMS. From then on its messages go out through that account. The
sender resolves the provider **per clinic**, caching for the length of a run,
and falls back to the central account for any clinic that has not set one up.

The password is stored in Vault, never in a column of ours:

- `set_clinic_sms_credentials` (admin, own clinic) writes it;
- `clinic_sms_status` (admin) reads back provider, username and sender title —
  **never** the password, which is why the form cannot prefill it;
- `clinic_sms_config` (service role only) is the one function that decrypts,
  and the app has no grant on it.

`supabase/tests/sms_reminders_test.sql` asserts each of those boundaries,
including that an admin cannot read the credentials table at all.

### Settings > SMS

The admin screen the failure notification links to: how much of the daily and
monthly allowance is gone, which account is paying, and the last fifty
messages with what the network made of each.
