#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

SHA="${1:?Usage: deploy-staging.sh RELEASE_SHA}"
MODE="${2:-check}"

ROOT="/opt/food"
STAGING="/opt/food-staging"
PROJECT="food-staging"

[[ "$SHA" =~ ^[0-9a-f]{40}$ ]] || {
  echo "ERROR: Invalid release SHA"
  exit 1
}

[[ "$MODE" == "check" || "$MODE" == "backup" ]] || {
  echo "ERROR: Mode must be check or backup"
  exit 1
}

echo "=== ACQUIRE STAGING DEPLOY LOCK ==="

exec 8>/tmp/foodesk-staging-deploy.lock

flock -n 8 || {
  echo "ERROR: Another staging deployment is running"
  exit 1
}

echo "STAGING_DEPLOY_LOCK=ACQUIRED"

echo "=== FOODESK STAGING PREFLIGHT ==="
echo "RELEASE_SHA=$SHA"
echo "MODE=$MODE"

echo "=== VERIFY STAGING PATH ==="
test -d "$STAGING"
test -f "$STAGING/compose.yaml"
test -f "$STAGING/.env"

if [[ -e "$STAGING/backups/.migration-in-progress" ]]; then
  echo "ERROR: Previous staging migration requires recovery review"
  echo "STAGING_RECOVERY_REQUIRED=YES"
  exit 1
fi

cd "$STAGING"

echo "=== VERIFY COMPOSE PROJECT ==="

PROJECT_NAME="$(
  docker compose config --format json |
    python3 -c '
import json, sys
print(json.load(sys.stdin)["name"])
'
)"

test "$PROJECT_NAME" = "$PROJECT"

echo "=== VERIFY DATABASE ISOLATION ==="

DB_VOLUME="$(
  docker inspect food-staging-db-1 \
    --format '{{range .Mounts}}{{if eq .Destination "/var/lib/postgresql/data"}}{{.Name}}{{end}}{{end}}'
)"

test "$DB_VOLUME" = "foodesk-staging-v2_postgres_data"

PRODUCTION_DB_VOLUME="$(
  docker inspect db \
    --format '{{range .Mounts}}{{if eq .Destination "/var/lib/postgresql/data"}}{{.Name}}{{end}}{{end}}'
)"

test "$DB_VOLUME" != "$PRODUCTION_DB_VOLUME"

echo "STAGING_DATABASE_ISOLATED=YES"

echo "=== VERIFY CONFIGURED VOLUMES ==="

docker compose config --format json |
  python3 -c '
import json, sys

cfg = json.load(sys.stdin)
expected = {
    "postgres_data": "foodesk-staging-v2_postgres_data",
    "django_static": "foodesk-staging-v2_django_static",
    "food_media": "foodesk-staging-v2_food_media",
}

for key, name in expected.items():
    assert cfg["volumes"][key]["name"] == name

print("STAGING_VOLUMES_VERIFIED=YES")
'

echo "=== VERIFY PRODUCTION HEALTH ==="

for service in db backend frontend; do
  test "$(
    docker inspect -f '{{.State.Health.Status}}' "$service"
  )" = healthy
done

echo "PRODUCTION_HEALTHY=YES"

echo "=== VERIFY STAGING HEALTH ==="

for service in db backend frontend; do
  test "$(
    docker inspect -f '{{.State.Health.Status}}' \
      "food-staging-${service}-1"
  )" = healthy
done

echo "STAGING_HEALTHY=YES"

echo "=== VERIFY STAGING MIGRATIONS ==="

docker compose exec -T backend \
  python manage.py migrate --check

echo "=== VERIFY CI RELEASE ==="

cd "$ROOT"
python3 scripts/release/verify-ci.py "$SHA"

echo "=== ENSURE VERIFIED RELEASE ==="

bash scripts/release/ensure-release.sh "$SHA"

echo "=== LOAD VERIFIED TARGET IMAGES ==="

bash scripts/release/load-release.sh "$SHA" load

echo "TARGET_IMAGES_LOADED=YES"

echo "=== VERIFY TARGET RELEASE MIGRATIONS ==="

cd "$STAGING"

STAGING_RELEASE_SHA="$SHA" \
  docker compose run \
    --rm \
    --no-deps \
    --pull never \
    --entrypoint python \
    migrator manage.py migrate --plan

echo "TARGET_MIGRATION_PLAN=VERIFIED"

echo "=== VERIFY BACKUP DIRECTORY ==="

test -d "$STAGING/backups"
test -w "$STAGING/backups"

if [[ "$MODE" == "backup" ]]; then
  echo "=== BACKUP STAGING DATABASE ==="

  cd "$STAGING"

  TEMP_BACKUP="$(
    mktemp "$STAGING/backups/staging-predeploy-$(date +%Y%m%d_%H%M%S).partial.XXXXXX"
  )"

  trap 'rm -f "$TEMP_BACKUP"' EXIT

  docker compose exec -T db \
    sh -c 'exec pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' \
    > "$TEMP_BACKUP"

  test -s "$TEMP_BACKUP"

  docker exec -i food-staging-db-1 \
    pg_restore --list < "$TEMP_BACKUP" > /dev/null

  FINAL_BACKUP="${TEMP_BACKUP%.partial.*}.dump"
  test ! -e "$FINAL_BACKUP"

  chmod 600 "$TEMP_BACKUP"
  mv -- "$TEMP_BACKUP" "$FINAL_BACKUP"

  trap - EXIT

  echo "STAGING_BACKUP=$FINAL_BACKUP"
  echo "STAGING_BACKUP_VERIFIED=YES"
fi

echo "=== PREFLIGHT SUCCESS ==="
echo "STAGING_PREFLIGHT=SUCCESS"
echo "PRODUCTION_MODIFIED=NO"
echo "STAGING_MODIFIED=NO"
