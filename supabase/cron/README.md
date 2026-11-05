# Scheduled jobs

| Script                                | Schedule     | What it does                                                         |
| ------------------------------------- | ------------ | -------------------------------------------------------------------- |
| `send-reminders.sh`                   | 18:00 daily  | Calls the `send-reminders` edge function for tomorrow's appointments |
| `send-notifications.sh`               | every minute | Drains the push queue                                                |
| `send-notifications.sh daily_agenda`  | 07:30 daily  | Each therapist's session count for today                             |
| `send-notifications.sh note_missing`  | every 30 min | Chases notes still missing two hours on                              |
| `send-notifications.sh daily_summary` | 20:00 daily  | The day in three numbers, for the admin                              |
| `../backup/backup.sh`                 | 03:15 daily  | `pg_dump`, gzip, mirror copy, retention                              |

They all read their secrets from `supabase/docker/.env` rather than storing them in
the database. A `pg_cron` job keeps its command text in `cron.job`, where the
service role key would be readable by anyone with database access; keeping the
schedule in the system crontab keeps every secret in one file.

```bash
sudo crontab -e
# 15 3 * * * BACKUP_MIRROR_DIR=/mnt/yedek /opt/klinikapp/supabase/backup/backup.sh >> /var/log/klinikapp-backup.log 2>&1
#  0 18 * * * /opt/klinikapp/supabase/cron/send-reminders.sh >> /var/log/klinikapp-reminders.log 2>&1
#  * * * * * /opt/klinikapp/supabase/cron/send-notifications.sh >> /var/log/klinikapp-notifications.log 2>&1
# 30  7 * * * /opt/klinikapp/supabase/cron/send-notifications.sh daily_agenda >> /var/log/klinikapp-notifications.log 2>&1
#  0 20 * * * /opt/klinikapp/supabase/cron/send-notifications.sh daily_summary >> /var/log/klinikapp-notifications.log 2>&1
# */30 * * * * /opt/klinikapp/supabase/cron/send-notifications.sh note_missing >> /var/log/klinikapp-notifications.log 2>&1
```

Running a generator twice is harmless — each one keys its rows so a repeat is a
no-op — which is also what makes the minute-by-minute drain safe to retry.

Türkiye has been on a fixed UTC+3 since 2016, so no daylight-saving adjustment
is needed. On a server kept in UTC, schedule 15:00 instead of 18:00.

## SMS reminders

`send-reminders.sh` is a thin wrapper; everything it needs lives in
`supabase/docker/.env` as `KLINIK_SMS_*` (see `supabase/functions/README.md`).
With no provider set the run is a dry run: it logs every reminder as `skipped`
and sends nothing, which is the safe default rather than a broken one.

The function refuses to send outside 09:00–20:00 in the clinic's own timezone,
so a crontab entry that drifts to the small hours wakes nobody up.
