#!/usr/bin/env bash
# Applies supabase/migrations to the Compose stack's database, in file-name
# order, skipping the ones already applied. The db init scripts run only when
# the data directory is first created, so they cannot do this.
#
#   sh supabase/scripts/apply-migrations.sh            # apply pending migrations
#   sh supabase/scripts/apply-migrations.sh --dry-run  # only list them
#
# Applied versions are recorded in supabase_migrations.schema_migrations, the
# table the Supabase CLI uses, so `supabase migration list` sees the same state.
# Each file runs in its own transaction together with its record: a failure
# leaves no half-applied migration behind and stops the run.

# Re-run under bash when started with `sh` (dash has no pipefail or ERR trap).
if [ -z "${BASH_VERSION:-}" ]; then exec bash "$0" "$@"; fi

set -Eeuo pipefail

trap 'echo "apply-migrations: failed at line $LINENO" >&2' ERR

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
MIGRATIONS_DIR="$SCRIPT_DIR/../migrations"
ENV_FILE="${ENV_FILE:-$SCRIPT_DIR/../docker/.env}"

DRY_RUN=false
case "${1:-}" in
  '') ;;
  --dry-run) DRY_RUN=true ;;
  *) echo "usage: $0 [--dry-run]" >&2; exit 2 ;;
esac

# Reads one key from docker/.env without sourcing it: upstream's file is
# Compose syntax, not shell (STUDIO_DEFAULT_ORGANIZATION=Default Organization).
env_value() {
  [[ -f "$ENV_FILE" ]] || return 0
  sed -n "s/^$1=//p" "$ENV_FILE" | tail -n 1 \
    | sed -e 's/^"\(.*\)"$/\1/' -e "s/^'\(.*\)'\$/\1/"
}

POSTGRES_PASSWORD="${POSTGRES_PASSWORD:-$(env_value POSTGRES_PASSWORD)}"
POSTGRES_DB="${POSTGRES_DB:-$(env_value POSTGRES_DB)}"

DB_CONTAINER="${DB_CONTAINER:-supabase-db}"
DB_NAME="${POSTGRES_DB:-postgres}"
DB_USER="${MIGRATIONS_DB_USER:-postgres}"

psql_db() {
  docker exec -i \
    -e PGPASSWORD="${POSTGRES_PASSWORD:?POSTGRES_PASSWORD is not set}" \
    "$DB_CONTAINER" \
    psql --username "$DB_USER" --dbname "$DB_NAME" \
    --no-psqlrc --quiet --set ON_ERROR_STOP=1 "$@"
}

psql_db <<'SQL'
set client_min_messages = warning;
create schema if not exists supabase_migrations;
create table if not exists supabase_migrations.schema_migrations (
  version text not null primary key,
  statements text[],
  name text
);
SQL

applied="$(psql_db --tuples-only --no-align \
  --command 'select version from supabase_migrations.schema_migrations')"

pending=0
for file in "$MIGRATIONS_DIR"/*.sql; do
  base="$(basename "$file")"
  # The name goes into SQL below, so only the documented pattern is accepted.
  if [[ ! "$base" =~ ^([0-9]{14})_([a-z0-9_]+)\.sql$ ]]; then
    echo "apply-migrations: unexpected file name: $base" >&2
    exit 1
  fi
  version="${BASH_REMATCH[1]}"
  name="${BASH_REMATCH[2]}"

  if grep -qx "$version" <<<"$applied"; then
    continue
  fi
  pending=$((pending + 1))

  if [[ "$DRY_RUN" == true ]]; then
    echo "pending  $base"
    continue
  fi

  echo "applying $base"
  {
    cat "$file"
    printf '\n;\ninsert into supabase_migrations.schema_migrations (version, name) values (%s, %s);\n' \
      "'$version'" "'$name'"
  } | psql_db --single-transaction --file -
done

if [[ "$DRY_RUN" == true ]]; then
  echo "$pending pending migration(s)."
else
  echo "$pending migration(s) applied; the database is up to date."
fi
