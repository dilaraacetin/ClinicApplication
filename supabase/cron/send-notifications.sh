#!/usr/bin/env bash
# Push notification delivery.
#   no argument: drain the queue of pending notifications;
#   <generator>: run that generator first, then drain.
# OS cron rather than pg_cron keeps the service role key out of the database.
#
# Crontab (local time; Türkiye has run on a fixed UTC+3 since 2016):
#   * * * * *   /opt/klinikapp/supabase/cron/send-notifications.sh              >> /var/log/klinikapp-notifications.log 2>&1
#   30 7 * * *  /opt/klinikapp/supabase/cron/send-notifications.sh daily_agenda  >> /var/log/klinikapp-notifications.log 2>&1
#   0 20 * * *  /opt/klinikapp/supabase/cron/send-notifications.sh daily_summary >> /var/log/klinikapp-notifications.log 2>&1
#   */30 * * * * /opt/klinikapp/supabase/cron/send-notifications.sh note_missing >> /var/log/klinikapp-notifications.log 2>&1
#
# Generators key their rows, so a repeated run is a no-op.

set -Eeuo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ENV_FILE="${ENV_FILE:-$SCRIPT_DIR/../docker/.env}"

# shellcheck source=supabase/scripts/lib/env.sh
source "$SCRIPT_DIR/../scripts/lib/env.sh"
# Read, not sourced: docker/.env is Compose syntax, not shell.
env_load "$ENV_FILE" SERVICE_ROLE_KEY SUPABASE_PUBLIC_URL FUNCTIONS_URL

FUNCTIONS_URL="${FUNCTIONS_URL:-${SUPABASE_PUBLIC_URL:-http://localhost:8000}/functions/v1}"
SERVICE_KEY="${SERVICE_ROLE_KEY:?SERVICE_ROLE_KEY tanımlı değil}"

GENERATOR="${1:-}"
if [[ -n "$GENERATOR" ]]; then
  BODY="$(printf '{"generate":"%s"}' "$GENERATOR")"
else
  BODY='{}'
fi

response="$(
  curl --silent --show-error --fail-with-body \
    --max-time 120 \
    -X POST "$FUNCTIONS_URL/send-notifications" \
    -H "Authorization: Bearer $SERVICE_KEY" \
    -H "Content-Type: application/json" \
    -d "$BODY"
)"

# Empty per-minute drains are not logged.
if [[ -n "$GENERATOR" || "$response" != *'"notifications":0'* ]]; then
  echo "[$(date -Is)] ${GENERATOR:-drain} $response"
fi
