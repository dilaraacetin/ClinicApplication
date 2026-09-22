# Edge Functions

## send-reminders

Texts tomorrow's patients their appointment time. Run nightly at 18:00 local
time by `supabase/cron/send-reminders.sh`.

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

| Variable                        | Meaning                                       |
| ------------------------------- | --------------------------------------------- |
| `SMS_PROVIDER`                  | `netgsm`, `iletimerkezi` or unset for dry-run |
| `SMS_API_URL`                   | Override the provider's endpoint (testing)    |
| `SMS_USERNAME` / `SMS_PASSWORD` | Provider credentials                          |
| `SMS_SENDER`                    | Registered sender title                       |
| `CLINIC_TIMEZONE`               | Defaults to `Europe/Istanbul`                 |

**The default sends nothing.** A provider has to be chosen deliberately, so a
half-configured deployment cannot text real patients by accident.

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
