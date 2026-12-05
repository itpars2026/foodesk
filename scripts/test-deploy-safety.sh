#!/usr/bin/env bash
set -Eeuo pipefail

cd "$(dirname "$0")/.."

SHA="cfb09177c24583be82ac8914e691e5115e10e326"

check_rejected() {
  local name="$1"
  local expected="$2"
  shift 2

  local output rc

  if output="$("$@" 2>&1)"; then
    echo "FAIL: $name unexpectedly succeeded"
    exit 1
  else
    rc=$?
  fi

  if ! grep -Fq "$expected" <<< "$output"; then
    echo "FAIL: $name returned unexpected error"
    printf '%s\n' "$output"
    exit 1
  fi

  echo "$name=PASS (exit=$rc)"
}

check_rejected \
  "PRODUCTION_WITHOUT_PERMISSION" \
  "Production deployment is disabled" \
  env \
    ALLOW_PRODUCTION_DEPLOY=false \
    IMAGE_SOURCE=registry \
    DEPLOY_DRY_RUN=0 \
    bash scripts/deploy-ghcr.sh "$SHA"

check_rejected \
  "LOCAL_PRODUCTION_FORBIDDEN" \
  "Production requires IMAGE_SOURCE=registry" \
  env \
    ALLOW_PRODUCTION_DEPLOY=true \
    IMAGE_SOURCE=local \
    DEPLOY_DRY_RUN=0 \
    bash scripts/deploy-ghcr.sh "$SHA"

check_rejected \
  "INVALID_RELEASE_SHA" \
  "Invalid release SHA" \
  env \
    ALLOW_PRODUCTION_DEPLOY=false \
    IMAGE_SOURCE=registry \
    DEPLOY_DRY_RUN=1 \
    bash scripts/deploy-ghcr.sh invalid-sha

python3 scripts/test-deploy-rollback.py

echo "=== STAGING ROLLBACK TESTS ==="
python3 scripts/test-staging-rollback.py

echo "STAGING_ROLLBACK_TESTS=SUCCESS"

echo "=== STAGING MIGRATION APPROVAL TESTS ==="
python3 scripts/test-staging-approval.py
echo "STAGING_APPROVAL_TESTS=SUCCESS"

echo "=== STAGING RUNNER INTEGRATION TESTS ==="
python3 scripts/test-staging-runner-integration.py
echo "STAGING_RUNNER_INTEGRATION_TESTS=SUCCESS"

echo "=== STAGING RUNNER E2E TESTS ==="
python3 scripts/test-staging-runner-e2e.py
echo "STAGING_RUNNER_E2E_TESTS=SUCCESS"

echo "DEPLOY_SAFETY_TESTS=SUCCESS"

echo "=== PRODUCTION RUNNER E2E TESTS ==="

python3 scripts/test-production-runner-e2e.py

echo "PRODUCTION_RUNNER_E2E_TESTS=SUCCESS"
