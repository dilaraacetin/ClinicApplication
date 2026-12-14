#!/usr/bin/env bash
# Checks that the ops scripts read supabase/docker/.env correctly.
#
# 1. scripts/lib/env.sh against fixtures/edge-cases.env.
# 2. backup.sh and both cron scripts run end to end against
#    fixtures/upstream.env.example, a copy of upstream's docker/.env.example,
#    with docker and curl replaced by stubs that record what they were given.
#    Sourcing that file used to stop all three scripts on their first line.
#
# Refresh the upstream copy whenever the pinned upstream version changes.
#
#   bash supabase/tests/ops/env_loading_test.sh

set -Eeuo pipefail

TEST_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SUPABASE_DIR="$(cd "$TEST_DIR/../.." && pwd)"
FIXTURES="$TEST_DIR/fixtures"
UPSTREAM_ENV="$FIXTURES/upstream.env.example"

# shellcheck source=supabase/scripts/lib/env.sh
source "$SUPABASE_DIR/scripts/lib/env.sh"

failures=0
check() {
  local name="$1" expected="$2" actual="$3"
  if [[ "$actual" == "$expected" ]]; then
    echo "ok    $name"
  else
    echo "FAIL  $name: expected [$expected], got [$actual]"
    failures=$((failures + 1))
  fi
}

# --- 1. The parser -----------------------------------------------------------

edge="$FIXTURES/edge-cases.env"
check 'plain value' 'simple' "$(env_get "$edge" PLAIN)"
check 'unquoted value with a space' 'Default Organization' "$(env_get "$edge" WITH_SPACES)"
check 'double quotes' 'two words' "$(env_get "$edge" DOUBLE_QUOTED)"
# shellcheck disable=SC2016 # the literal $NOT is the point
check 'single quotes, no expansion' 'it is $NOT expanded' "$(env_get "$edge" SINGLE_QUOTED)"
check 'escaped double quote' 'say "hi"' "$(env_get "$edge" ESCAPED_QUOTE)"
check '= at the end of a value' 'abc+/def==' "$(env_get "$edge" BASE64_KEY)"
check '= and & inside a URL' 'postgres://u:p@db:5432/x?sslmode=require&a=b' "$(env_get "$edge" URL_WITH_QUERY)"
check '= inside quotes' 'k=v=w' "$(env_get "$edge" QUOTED_EQUALS)"
check 'inline comment dropped' 'value' "$(env_get "$edge" INLINE_COMMENT)"
check '# without a space is kept' 'abc#def' "$(env_get "$edge" HASH_IN_VALUE)"
check '# inside quotes is kept' 'a # b' "$(env_get "$edge" QUOTED_HASH)"
check 'spaces around key and =' 'padded value' "$(env_get "$edge" INDENTED)"
check 'export prefix' 'yes' "$(env_get "$edge" EXPORTED)"
check 'empty value' '' "$(env_get "$edge" EMPTY)"
check 'empty quotes' '' "$(env_get "$edge" EMPTY_QUOTED)"
check 'last assignment wins' 'second' "$(env_get "$edge" REPEATED)"
check 'commented-out key' '' "$(env_get "$edge" COMMENTED)"
check 'CRLF line ending' 'crlf' "$(env_get "$edge" CRLF_VALUE)"
check 'missing key' '' "$(env_get "$edge" NO_SUCH_KEY)"
check 'missing file' '' "$(env_get "$FIXTURES/no-such-file" PLAIN)"

PLAIN='from environment'
env_load "$edge" PLAIN DOUBLE_QUOTED
check 'environment wins over the file' 'from environment' "$PLAIN"
check 'env_load fills an unset key' 'two words' "$DOUBLE_QUOTED"

check 'upstream: unquoted value with a space' 'Default Organization' \
  "$(env_get "$UPSTREAM_ENV" STUDIO_DEFAULT_ORGANIZATION)"

# --- 2. The scripts, against upstream's template ----------------------------

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
mkdir -p "$work/bin" "$work/dumps" "$work/mirror"

cat >"$work/bin/docker" <<'STUB'
#!/usr/bin/env bash
printf '%s\n' "$@" >>"$STUB_LOG.docker"
echo '-- stub dump'
STUB
cat >"$work/bin/curl" <<'STUB'
#!/usr/bin/env bash
printf '%s\n' "$@" >>"$STUB_LOG.curl"
echo '{"notifications":1}'
STUB
chmod +x "$work/bin/docker" "$work/bin/curl"

# Only the stubs, the fixture and the paths reach the scripts; nothing from
# the runner's own environment can stand in for a value the file must supply.
run_script() {
  env -i \
    PATH="$work/bin:$PATH" HOME="$work" STUB_LOG="$work/log" \
    ENV_FILE="$UPSTREAM_ENV" BACKUP_DIR="$work/dumps" BACKUP_MIRROR_DIR="$work/mirror" \
    bash "$@" >"$work/out" 2>&1
}

expected_password="$(env_get "$UPSTREAM_ENV" POSTGRES_PASSWORD)"
expected_key="$(env_get "$UPSTREAM_ENV" SERVICE_ROLE_KEY)"
expected_url="$(env_get "$UPSTREAM_ENV" SUPABASE_PUBLIC_URL)/functions/v1"

for script in backup/backup.sh cron/send-reminders.sh cron/send-notifications.sh; do
  rm -f "$work/log".*
  if run_script "$SUPABASE_DIR/$script"; then
    check "$script exits 0" 0 0
  else
    check "$script exits 0" 0 "$?"
    sed 's/^/      /' "$work/out"
    continue
  fi

  case "$script" in
    backup/*)
      check "$script passes POSTGRES_PASSWORD" 1 \
        "$(grep -cxF "PGPASSWORD=$expected_password" "$work/log.docker" || true)"
      check "$script wrote a dump" 1 "$(find "$work/dumps" -name 'klinikapp-*.sql.gz' | wc -l | tr -d ' ')"
      ;;
    *)
      check "$script sends SERVICE_ROLE_KEY" 1 \
        "$(grep -cxF "Authorization: Bearer $expected_key" "$work/log.curl" || true)"
      check "$script calls SUPABASE_PUBLIC_URL" 1 \
        "$(grep -c "^$expected_url/" "$work/log.curl" || true)"
      ;;
  esac
done

echo
if ((failures > 0)); then
  echo "$failures check(s) failed."
  exit 1
fi
echo 'All checks passed.'
