#!/usr/bin/env bash
# Installs upstream's self-hosted Supabase stack (the docker/ folder of
# github.com/supabase/supabase) into supabase/docker, at the ref pinned in
# supabase/docker.version. Safe to run again: local data is never touched.
#
#   sh supabase/scripts/fetch-docker.sh

# Re-run under bash when started with `sh` (dash has no pipefail or ERR trap).
if [ -z "${BASH_VERSION:-}" ]; then exec bash "$0" "$@"; fi

set -Eeuo pipefail

UPSTREAM_REPO="https://github.com/supabase/supabase.git"
SUPABASE_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
VERSION_FILE="$SUPABASE_DIR/docker.version"
TARGET_DIR="$SUPABASE_DIR/docker"

trap 'echo "fetch-docker: failed at line $LINENO" >&2' ERR

for cmd in git rsync; do
  command -v "$cmd" >/dev/null || { echo "fetch-docker: $cmd is required" >&2; exit 1; }
done

# First line that is neither blank nor a comment.
REF="$(awk '!/^[[:space:]]*(#|$)/ { print $1; exit }' "$VERSION_FILE")"
if [ -z "$REF" ]; then
  echo "fetch-docker: no ref found in $VERSION_FILE" >&2
  exit 1
fi

WORK_DIR="$(mktemp -d)"
trap 'rm -rf "$WORK_DIR"' EXIT

echo "Fetching supabase/supabase docker/ at $REF ..."
git -C "$WORK_DIR" init -q
git -C "$WORK_DIR" remote add origin "$UPSTREAM_REPO"
git -C "$WORK_DIR" sparse-checkout set docker
git -C "$WORK_DIR" fetch -q --depth 1 --filter=blob:none origin "$REF"
git -C "$WORK_DIR" -c advice.detachedHead=false checkout -q FETCH_HEAD

if [ ! -f "$WORK_DIR/docker/docker-compose.yml" ]; then
  echo "fetch-docker: $REF has no docker/docker-compose.yml" >&2
  exit 1
fi

# Local data is excluded, so it is never overwritten; without --delete nothing
# in the target is ever removed. dev/ and tests/ are upstream's own CI.
mkdir -p "$TARGET_DIR"
rsync -rlp --checksum \
  --exclude='/.env' \
  --exclude='/volumes/db/data' \
  --exclude='/volumes/storage' \
  --exclude='/volumes/snippets' \
  --exclude='/dev' \
  --exclude='/tests' \
  "$WORK_DIR/docker/" "$TARGET_DIR/"

echo
echo "supabase/docker is at $REF."
if [ ! -f "$TARGET_DIR/.env" ]; then
  echo "Create the secrets first (see supabase/README.md):"
  echo "  cd supabase/docker && cp .env.example .env && sh utils/generate-keys.sh"
fi
echo "Next, from supabase/docker:"
echo "  docker compose -f docker-compose.yml -f ../docker-compose.klinikapp.yml up -d"
