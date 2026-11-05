#!/usr/bin/env bash
# Notification delivery (docs/05 § 2).
#
# Two jobs in one script:
#   * with no argument it drains the queue — the pushes waiting for the
#     notifications that triggers wrote since the last tick;
#   * with an argument it first runs that generator, then drains.
#
# The service role key stays in supabase/docker/.env rather than inside the
# database, which is why this is OS cron and a shell script instead of pg_cron
# — the same reasoning as send-reminders.sh.
#
# Crontab (local time; Türkiye has run on a fixed UTC+3 since 2016):
#   * * * * *   /opt/klinikapp/supabase/cron/send-notifications.sh              >> /var/log/klinikapp-notifications.log 2>&1
#   30 7 * * *  /opt/klinikapp/supabase/cron/send-notifications.sh daily_agenda  >> /var/log/klinikapp-notifications.log 2>&1
#   0 20 * * *  /opt/klinikapp/supabase/cron/send-notifications.sh daily_summary >> /var/log/klinikapp-notifications.log 2>&1
#   */30 * * * * /opt/klinikapp/supabase/cron/send-notifications.sh note_missing >> /var/log/klinikapp-notifications.log 2>&1
#
# Running a generator twice is harmless: each one keys its rows so a repeat is
# a no-op, which is what makes the minute-by-minute drain safe as well.

set -Eeuo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ENV_FILE="${ENV_FILE:-$SCRIPT_DIR/../docker/.env}"

if [[ -f "$ENV_FILE" ]]; then
  set -a
  # shellcheck disable=SC1090
  source "$ENV_FILE"
  set +a
fi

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

# The per-minute drain is quiet when there is nothing to do, so the log stays
# readable instead of filling with empty ticks.
if [[ -n "$GENERATOR" || "$response" != *'"notifications":0'* ]]; then
  echo "[$(date -Is)] ${GENERATOR:-drain} $response"
fi
