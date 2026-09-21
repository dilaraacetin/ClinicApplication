#!/usr/bin/env bash
# Daily database backup (docs/00-PROJE-GENEL.md § 7.5).
#
# Backups stay inside Türkiye: the primary copy on this server, the second copy
# on the secondary storage in Türkiye pointed to by BACKUP_MIRROR_DIR. They are
# never copied to an object store abroad (S3 us-east-1, GCS, etc.).
#
# Cron example (nightly at 03:15):
#   15 3 * * * /opt/klinikapp/supabase/backup/backup.sh >> /var/log/klinikapp-backup.log 2>&1

set -Eeuo pipefail

# The dump contains patient data, so the file must be owner-readable from the
# moment it is created. Applying chmod afterwards leaves a window in which the
# file is readable under the default umask.
umask 077

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ENV_FILE="${ENV_FILE:-$SCRIPT_DIR/../docker/.env}"

# POSTGRES_PASSWORD, POSTGRES_DB and POSTGRES_PORT are read from docker/.env.
if [[ -f "$ENV_FILE" ]]; then
  set -a
  # shellcheck disable=SC1090
  source "$ENV_FILE"
  set +a
fi

DB_CONTAINER="${DB_CONTAINER:-supabase-db}"
DB_NAME="${POSTGRES_DB:-postgres}"
DB_USER="${BACKUP_DB_USER:-postgres}"
BACKUP_DIR="${BACKUP_DIR:-$SCRIPT_DIR/dumps}"
MIRROR_DIR="${BACKUP_MIRROR_DIR:-}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-30}"

timestamp="$(date +%Y%m%d-%H%M%S)"
dump_file="$BACKUP_DIR/klinikapp-$timestamp.sql.gz"

mkdir -p "$BACKUP_DIR"

echo "[$(date -Is)] backup starting -> $dump_file"

# pg_dump runs inside the container; the password is passed via the environment
# rather than on the command line.
docker exec \
  -e PGPASSWORD="${POSTGRES_PASSWORD:?POSTGRES_PASSWORD is not set}" \
  "$DB_CONTAINER" \
  pg_dump --username "$DB_USER" --dbname "$DB_NAME" --format=plain --no-owner \
  | gzip -9 > "$dump_file.partial"

# Only a completed dump is moved to its final name; a partial file is not a backup.
mv "$dump_file.partial" "$dump_file"
chmod 600 "$dump_file"

size="$(du -h "$dump_file" | cut -f1)"
echo "[$(date -Is)] backup complete ($size)"

# Second copy — separate storage inside Türkiye.
if [[ -n "$MIRROR_DIR" ]]; then
  mkdir -p "$MIRROR_DIR"
  cp -p "$dump_file" "$MIRROR_DIR/"
  echo "[$(date -Is)] second copy written: $MIRROR_DIR"
else
  echo "[$(date -Is)] WARNING: BACKUP_MIRROR_DIR is not set, only one copy exists."
fi

# Remove backups past the retention window.
find "$BACKUP_DIR" -name 'klinikapp-*.sql.gz' -type f -mtime "+$RETENTION_DAYS" -delete
if [[ -n "$MIRROR_DIR" ]]; then
  find "$MIRROR_DIR" -name 'klinikapp-*.sql.gz' -type f -mtime "+$RETENTION_DAYS" -delete
fi

echo "[$(date -Is)] removed backups older than $RETENTION_DAYS days"
