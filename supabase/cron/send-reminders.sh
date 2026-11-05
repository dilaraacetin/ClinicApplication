#!/usr/bin/env bash
# Nightly appointment reminders (docs/01-BACKEND.md § 6).
#
# Calls the send-reminders edge function, which texts tomorrow's patients.
#
# The service role key stays in supabase/docker/.env, the same place as every
# other secret, rather than inside the database where a pg_cron command would
# expose it to anyone who can read cron.job.
#
# Crontab:
#    0 18 * * *   …/send-reminders.sh               >> /var/log/klinikapp-reminders.log 2>&1
#    0 19 * * *   …/send-reminders.sh               >> /var/log/klinikapp-reminders.log 2>&1
#   */15 9-19 * * * …/send-reminders.sh cancellations    >> /var/log/klinikapp-reminders.log 2>&1
#    30 * * * *     …/send-reminders.sh delivery-reports >> /var/log/klinikapp-reminders.log 2>&1
#
# The 19:00 line is the retry: a reminder that already went out is excluded by
# a unique index, so the second run picks up exactly the failures. It is one
# retry and not an endless one because the database stops offering an
# appointment after two failed attempts — not because the crontab has two lines.
#
# The quarter-hourly line sends the cancellation message for an appointment
# called off after its reminder went out. Scheduled inside the quiet-hours
# window since the function refuses to send outside it anyway.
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
