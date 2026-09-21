# Backups

`backup.sh` takes a daily `pg_dump`, gzips it and applies the retention window.

| Variable                | Default          | Description                                               |
| ----------------------- | ---------------- | --------------------------------------------------------- |
| `ENV_FILE`              | `../docker/.env` | File the Postgres credentials are read from               |
| `DB_CONTAINER`          | `supabase-db`    | Container that pg_dump runs in                            |
| `BACKUP_DIR`            | `./dumps`        | Primary backup directory (not committed)                  |
| `BACKUP_MIRROR_DIR`     | —                | Second storage inside Türkiye; **required in production** |
| `BACKUP_RETENTION_DAYS` | `30`             | Backups older than this are deleted                       |

Setup:

```bash
sudo crontab -e
# 15 3 * * * BACKUP_MIRROR_DIR=/mnt/backup /opt/klinikapp/supabase/backup/backup.sh >> /var/log/klinikapp-backup.log 2>&1
```

Restore:

```bash
gunzip -c dumps/klinikapp-20260921-031500.sql.gz | docker exec -i supabase-db psql -U postgres -d postgres
```

Backups contain patient data: file permissions must be `600`, the disk must be
encrypted, and backups are **under no circumstances** copied to storage outside
Türkiye. A restore drill is carried out quarterly and its result recorded.
