#!/usr/bin/env bash
set -Eeuo pipefail

ENVIRONMENT="${1:?Environment required}"
SHA="${2:?Release SHA required}"

[[ "$SHA" =~ ^[0-9a-f]{40}$ ]]

case "$ENVIRONMENT" in
  staging)
    PREFIX=food-staging-
    SUFFIX=-1
    TASK_PROJECT=food-staging
    TASK_WORKER=food-staging-celery
    TASK_REDIS=food-staging-redis
    URL=http://127.0.0.1:18080
    ENV_FILE=/opt/food-staging/.env

    grep -qx "STAGING_RELEASE_SHA=$SHA" "$ENV_FILE"
    ;;

  production)
    PREFIX=
    SUFFIX=
    TASK_PROJECT=food-reservation
    TASK_WORKER=celery
    TASK_REDIS=redis
    URL=https://foodesk.ir
    ENV_FILE=/opt/food/.env

    grep -qx "BACKEND_IMAGE_TAG=$SHA" "$ENV_FILE"
    grep -qx "FRONTEND_IMAGE_TAG=$SHA" "$ENV_FILE"

    test ! -e /opt/nginx/maintenance/enabled
    ;;

  *)
    echo "ERROR: Invalid environment"
    exit 1
    ;;
esac

echo "=== VERIFY $ENVIRONMENT HEALTH ==="

for service in db backend frontend
do
  container="${PREFIX}${service}${SUFFIX}"

  health="$(docker inspect \
    -f '{{.State.Health.Status}}' "$container")"

  test "$health" = healthy

  echo "$container=$health"
done

echo "=== VERIFY EXACT RELEASE IMAGES ==="

for service in backend frontend
do
  container="${PREFIX}${service}${SUFFIX}"

  expected="ghcr.io/itpars2026/foodesk-${service}:${SHA}"

  actual="$(docker inspect \
    -f '{{.Config.Image}}' "$container")"

  test "$actual" = "$expected"

  running_id="$(docker inspect \
    -f '{{.Image}}' "$container")"

  expected_id="$(docker image inspect \
    -f '{{.Id}}' "$expected")"

  test "$running_id" = "$expected_id"

  revision="$(docker image inspect \
    -f '{{index .Config.Labels "org.opencontainers.image.revision"}}' \
    "$running_id")"

  test "$revision" = "$SHA"

  echo "$container=IMAGE_VERIFIED"
done

echo "=== VERIFY TASK SERVICES ==="
# shellcheck source=scripts/release/task-services.sh
source "$(dirname "${BASH_SOURCE[0]}")/task-services.sh"
backend_id="$(docker inspect -f '{{.Image}}' "${PREFIX}backend${SUFFIX}")"
task_verify_broker
task_verify_worker "$backend_id"
test "$(docker inspect -f '{{.Config.Image}}' "$TASK_WORKER")" = "ghcr.io/itpars2026/foodesk-backend:$SHA"
echo "TASK_SERVICES_VERIFIED=YES"

echo "=== VERIFY API RESPONSE ==="

curl --noproxy '*' \
  --fail --silent --show-error \
  --max-time 20 \
  "$URL/api/v1/health" |
python3 -c '
import json
import sys

data = json.load(sys.stdin)

if data.get("status") != "ok":
    raise SystemExit("API_HEALTH_FAILED")

print("API_HEALTH=VERIFIED")
'

echo "=== VERIFY FRONTEND RESPONSE ==="

curl --noproxy '*' \
  --fail --silent --show-error \
  --max-time 20 \
  "$URL/" |
python3 -c '
import sys

html = sys.stdin.read().lower()

if "<html" not in html or "<script" not in html:
    raise SystemExit("FRONTEND_RESPONSE_INVALID")

print("FRONTEND_HTTP=VERIFIED")
'

echo "ENVIRONMENT=$ENVIRONMENT"
echo "RELEASE_SHA=$SHA"
echo "POST_DEPLOYMENT_VERIFICATION=SUCCESS"
