# shellcheck shell=bash
# Reads keys from supabase/docker/.env for the ops scripts, without sourcing it.
#
# The file is Compose's dotenv syntax, not shell: upstream's template has lines
# such as `STUDIO_DEFAULT_ORGANIZATION=Default Organization`, which `source`
# runs as a command and, under `set -e`, stops the script on.
#
#   source "$SCRIPT_DIR/../scripts/lib/env.sh"
#   env_load "$ENV_FILE" POSTGRES_PASSWORD POSTGRES_DB
#
# A variable already set in the environment wins over the file, as in Compose.
# Supported: `KEY=value`, `export KEY=value`, spaces around `=`, `=` inside the
# value, "double" and 'single' quotes, a ` # comment` after an unquoted value,
# CRLF line endings. Not supported: values spanning lines, ${VAR} interpolation.

# Prints the value of KEY in FILE (the last assignment wins). Prints nothing,
# and still succeeds, when the file or the key is missing.
env_get() {
  local file="$1" key="$2" line value="" found=""
  [[ -f "$file" ]] || return 0

  while IFS= read -r line || [[ -n "$line" ]]; do
    line="${line%$'\r'}"
    if [[ "$line" =~ ^[[:space:]]*(export[[:space:]]+)?([A-Za-z_][A-Za-z0-9_]*)[[:space:]]*=(.*)$ ]] \
      && [[ "${BASH_REMATCH[2]}" == "$key" ]]; then
      value="${BASH_REMATCH[3]}"
      found=1
    fi
  done <"$file"
  [[ -n "$found" ]] || return 0

  # Leading whitespace.
  value="${value#"${value%%[![:space:]]*}"}"

  if [[ "$value" =~ ^\"(.*)\"[[:space:]]*(#.*)?$ ]]; then
    value="${BASH_REMATCH[1]}"
    value="${value//\\\"/\"}"
    value="${value//\\\\/\\}"
  elif [[ "$value" =~ ^\'(.*)\'[[:space:]]*(#.*)?$ ]]; then
    value="${BASH_REMATCH[1]}"
  else
    # An unquoted value ends at whitespace followed by `#`.
    value="${value%%[[:space:]]#*}"
    value="${value%"${value##*[![:space:]]}"}"
  fi

  printf '%s' "$value"
}

# Sets each KEY that is unset or empty from FILE. Keys absent from the file
# stay as they were, so the caller's own defaults still apply.
env_load() {
  local file="$1" key value
  shift
  for key in "$@"; do
    [[ -z "${!key:-}" ]] || continue
    value="$(env_get "$file" "$key")"
    [[ -n "$value" ]] || continue
    printf -v "$key" '%s' "$value"
  done
}
