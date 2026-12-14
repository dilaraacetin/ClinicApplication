#!/usr/bin/env bash
# Nightly appointment reminders: calls the send-reminders edge function.
# OS cron rather than pg_cron keeps the service role key out of cron.job,
# which anyone with database read access could see.
#
# Crontab:
#    0 18 * * *   …/send-reminders.sh               >> /var/log/klinikapp-reminders.log 2>&1
#    0 19 * * *   …/send-reminders.sh               >> /var/log/klinikapp-reminders.log 2>&1
#   */15 9-19 * * * …/send-reminders.sh cancellations    >> /var/log/klinikapp-reminders.log 2>&1
#    30 * * * *     …/send-reminders.sh delivery-reports >> /var/log/klinikapp-reminders.log 2>&1
#
# 19:00 is the retry: a unique index excludes reminders already sent, and the
# database stops offering an appointment after two failed attempts.
# The quarter-hourly line sends cancellation messages for appointments called
# off after their reminder went out; it stays inside the 09:00–20:00 send window.
#
# Türkiye is on fixed UTC+3 (no DST). On a UTC server, schedule 15:00 instead.

set -Eeuo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ENV_FILE="${ENV_FILE:-$SCRIPT_DIR/../docker/.env}"

# shellcheck source=supabase/scripts/lib/env.sh
source "$SCRIPT_DIR/../scripts/lib/env.sh"
# Read, not sourced: docker/.env is Compose syntax, not shell.
env_load "$ENV_FILE" SERVICE_ROLE_KEY SUPABASE_PUBLIC_URL FUNCTIONS_URL

FUNCTIONS_URL="${FUNCTIONS_URL:-${SUPABASE_PUBLIC_URL:-http://localhost:8000}/functions/v1}"
SERVICE_KEY="${SERVICE_ROLE_KEY:?SERVICE_ROLE_KEY tanımlı değil}"

MODE="${1:-}"
case "$MODE" in
  cancellations|delivery-reports) BODY="$(printf '{"mode":"%s"}' "$MODE")" ;;
  '')                             BODY='{}' ;;
  *) echo "bilinmeyen mod: $MODE" >&2; exit 2 ;;
esac

echo "[$(date -Is)] ${MODE:-hatırlatmalar} gönderiliyor"

# --fail-with-body so a non-2xx answer is both reported and readable.
response="$(
  curl --silent --show-error --fail-with-body \
    --max-time 120 \
    -X POST "$FUNCTIONS_URL/send-reminders" \
    -H "Authorization: Bearer $SERVICE_KEY" \
    -H "Content-Type: application/json" \
    -d "$BODY"
)"

echo "[$(date -Is)] $response"
