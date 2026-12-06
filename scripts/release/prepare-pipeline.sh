#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

SHA="${1:?Usage: prepare-pipeline.sh RELEASE_SHA}"

[[ "$SHA" =~ ^[0-9a-f]{40}$ ]] || {
  echo "ERROR: Invalid release SHA"
  exit 1
}

ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT"

export HTTP_PROXY=http://127.0.0.1:10809
export HTTPS_PROXY="$HTTP_PROXY"
export http_proxy="$HTTP_PROXY"
export https_proxy="$HTTPS_PROXY"
export NO_PROXY=localhost,127.0.0.1
export no_proxy="$NO_PROXY"
export GIT_TERMINAL_PROMPT=0

exec 7>/tmp/foodesk-release-prepare.lock

flock -n 7 || {
  echo "ERROR: Another release preparation is running"
  exit 1
}

echo "=== VERIFY LOCAL WORKTREE ==="

test "$(git branch --show-current)" = main
test -z "$(git status --porcelain)"

echo "=== FETCH REMOTE MAIN ==="

git \
  -c http.proxy=http://127.0.0.1:10809 \
  -c credential.helper='!gh auth git-credential' \
  fetch origin main

REMOTE_SHA="$(git rev-parse FETCH_HEAD)"

echo "TARGET_SHA=$SHA"
echo "REMOTE_SHA=$REMOTE_SHA"

if [[ "$REMOTE_SHA" != "$SHA" ]]; then
  echo "ERROR: Release is no longer current main"
  exit 1
fi

echo "=== VERIFY RELEASE CI ==="

python3 scripts/release/verify-ci.py "$SHA"

echo "=== VERIFY FAST-FORWARD ==="

git merge-base --is-ancestor HEAD "$SHA"

echo "=== SYNCHRONIZE VPS ==="

git merge --ff-only "$SHA"

test "$(git rev-parse HEAD)" = "$SHA"
test -z "$(git status --porcelain)"

echo "=== PREPARE VERIFIED RELEASE ==="

bash scripts/release/ensure-release.sh "$SHA"

echo "=== VERIFY RELEASE ARCHIVES ==="

bash scripts/release/load-release.sh "$SHA" check

echo "=== RECHECK REMOTE MAIN ==="

git \
  -c http.proxy=http://127.0.0.1:10809 \
  -c credential.helper='!gh auth git-credential' \
  fetch origin main

test "$(git rev-parse FETCH_HEAD)" = "$SHA"

echo "RELEASE_SHA=$SHA"
echo "PIPELINE_PREPARATION=SUCCESS"
echo "PRODUCTION_MODIFIED=NO"
echo "STAGING_MODIFIED=NO"
