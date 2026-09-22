#!/usr/bin/env bash
# Nightly appointment reminders (docs/01-BACKEND.md § 6).
#
# Calls the send-reminders edge function, which texts tomorrow's patients.
#
# The service role key stays in supabase/docker/.env, the same place as every
# other secret, rather than inside the database where a pg_cron command would
# expose it to anyone who can read cron.job.
#
# Crontab (18:00 local time, every day):
#   0 18 * * * /opt/klinikapp/supabase/cron/send-reminders.sh >> /var/log/klinikapp-reminders.log 2>&1
#
# Türkiye has run on a fixed UTC+3 since 2016, so the server clock needs no
# daylight-saving adjustment. On a UTC server, schedule 15:00 instead.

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

echo "[$(date -Is)] hatırlatmalar gönderiliyor"

# --fail-with-body so a non-2xx answer is both reported and readable.
response="$(
  curl --silent --show-error --fail-with-body \
    --max-time 120 \
    -X POST "$FUNCTIONS_URL/send-reminders" \
    -H "Authorization: Bearer $SERVICE_KEY" \
    -H "Content-Type: application/json" \
    -d '{}'
)"

echo "[$(date -Is)] $response"
