# Scheduled jobs

| Script                | Schedule    | What it does                                                         |
| --------------------- | ----------- | -------------------------------------------------------------------- |
| `send-reminders.sh`   | 18:00 daily | Calls the `send-reminders` edge function for tomorrow's appointments |
| `../backup/backup.sh` | 03:15 daily | `pg_dump`, gzip, mirror copy, retention                              |

Both read their secrets from `supabase/docker/.env` rather than storing them in
the database. A `pg_cron` job keeps its command text in `cron.job`, where the
service role key would be readable by anyone with database access; keeping the
schedule in the system crontab keeps every secret in one file.

```bash
sudo crontab -e
# 15 3 * * * BACKUP_MIRROR_DIR=/mnt/yedek /opt/klinikapp/supabase/backup/backup.sh >> /var/log/klinikapp-backup.log 2>&1
#  0 18 * * * /opt/klinikapp/supabase/cron/send-reminders.sh >> /var/log/klinikapp-reminders.log 2>&1
```

Türkiye has been on a fixed UTC+3 since 2016, so no daylight-saving adjustment
is needed. On a server kept in UTC, schedule 15:00 instead of 18:00.
