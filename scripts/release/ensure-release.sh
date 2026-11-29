#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"

SHA="${1:?Usage: ensure-release.sh COMMIT_SHA}"

[[ "$SHA" =~ ^[0-9a-f]{40}$ ]] || {
  echo "ERROR: Invalid release SHA"
  exit 1
}

BASE="/opt/foodesk-releases"
DEST="$BASE/$SHA"

export HTTP_PROXY=http://127.0.0.1:10809
export HTTPS_PROXY=http://127.0.0.1:10809
export ALL_PROXY=http://127.0.0.1:10809
export NO_PROXY=localhost,127.0.0.1

echo "=== ENSURE VERIFIED RELEASE ==="
echo "SHA=$SHA"

if [[ -d "$DEST" ]]; then
  echo "=== EXISTING RELEASE ==="

  bash "$SCRIPT_DIR/load-release.sh" "$SHA" check

  echo "EXISTING_RELEASE_VERIFIED=YES"
  exit 0
fi

echo "=== FETCH REGISTRY DIGESTS ==="

get_digest() {
  local service="$1"

  skopeo --override-os linux --override-arch amd64 \
    inspect \
    --format '{{.Digest}}' \
    "docker://ghcr.io/itpars2026/foodesk-$service:$SHA"
}

FRONTEND_DIGEST="$(get_digest frontend)"
BACKEND_DIGEST="$(get_digest backend)"

echo "FRONTEND_DIGEST=$FRONTEND_DIGEST"
echo "BACKEND_DIGEST=$BACKEND_DIGEST"

echo "=== PREPARE RELEASE ==="

bash "$SCRIPT_DIR/prepare-release.sh" \
  "$SHA" \
  "$FRONTEND_DIGEST" \
  "$BACKEND_DIGEST"

echo "=== FINAL RELEASE VALIDATION ==="

bash "$SCRIPT_DIR/load-release.sh" "$SHA" check

echo "ENSURE_RELEASE=SUCCESS"
echo "PRODUCTION_MODIFIED=NO"
