#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

# Resolve the repository root from this script's location.
SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd -- "$SCRIPT_DIR/.." && pwd)"
cd "$PROJECT_DIR"

SHA="${1:?Usage: deploy-ghcr.sh COMMIT_SHA}"
IMAGE_SOURCE="${IMAGE_SOURCE:-registry}"
REPO="ghcr.io/itpars2026"
BACKUP_DIR="/opt/food/backups"

if [[ ! "$SHA" =~ ^[0-9a-f]{40}$ ]]; then
  echo "ERROR: Invalid release SHA"
  exit 1
fi

if [[ "$IMAGE_SOURCE" != local && "$IMAGE_SOURCE" != registry ]]; then
  echo "ERROR: IMAGE_SOURCE must be local or registry"
  exit 1
fi

DEPLOY_DRY_RUN="${DEPLOY_DRY_RUN:-0}"

if [[ "$DEPLOY_DRY_RUN" != 0 && "$DEPLOY_DRY_RUN" != 1 ]]; then
  echo "ERROR: DEPLOY_DRY_RUN must be 0 or 1"
  exit 1
fi

DEPLOY_PREFLIGHT="${DEPLOY_PREFLIGHT:-0}"

if [[ "$DEPLOY_PREFLIGHT" != 0 &&
      "$DEPLOY_PREFLIGHT" != 1 ]]; then
  echo "ERROR: Invalid DEPLOY_PREFLIGHT"
  exit 1
fi

if [[ "$DEPLOY_PREFLIGHT" == 1 ]]; then
  if [[ "$DEPLOY_DRY_RUN" != 1 ||
        "$IMAGE_SOURCE" != registry ]]; then
    echo "ERROR: Preflight requires registry dry-run"
    exit 1
  fi
fi

# Production must use the CI-authorized registry release path.
if [[ "$DEPLOY_DRY_RUN" == 0 && "$IMAGE_SOURCE" != registry ]]; then
  echo "ERROR: Production requires IMAGE_SOURCE=registry"
  exit 1
fi

# Production deployment is disabled by default.
# Dry-runs do not replace running containers.
ALLOW_PRODUCTION_DEPLOY="${ALLOW_PRODUCTION_DEPLOY:-false}"

if [[ "$ALLOW_PRODUCTION_DEPLOY" != true &&
      "$ALLOW_PRODUCTION_DEPLOY" != false ]]; then
  echo "ERROR: ALLOW_PRODUCTION_DEPLOY must be true or false"
  exit 1
fi

if [[ "$DEPLOY_DRY_RUN" != 1 &&
      "$ALLOW_PRODUCTION_DEPLOY" != true ]]; then
  echo "ERROR: Production deployment is disabled"
  echo "Set ALLOW_PRODUCTION_DEPLOY=true explicitly to authorize it"
  exit 1
fi

exec 9>/tmp/foodesk-deploy.lock
flock -n 9 || {
  echo "ERROR: Another deployment is running"
  exit 1
}

echo "=== FOODESK DEPLOYMENT ==="
echo "Release: $SHA"
echo "Image source: $IMAGE_SOURCE"

test "$(git branch --show-current)" = main

# Local deployments must use the checked-out release.
# The deployment script may have uncommitted changes,
# but the application source is not switched or merged.
if [[ "$IMAGE_SOURCE" == local ]]; then
  # The release commit must exist in the local repository.
  git cat-file -e "${SHA}^{commit}" || {
    echo "ERROR: Release commit not found locally"
    exit 1
  }

  # Local images must match the application and Compose source.
  # CI/CD script and workflow changes are allowed during dry-runs.
  APP_PATHS=(
    backend
    frontend
    docker-compose.yml
    docker-compose.yaml
    compose.yml
    compose.yaml
  )

  if ! git diff --quiet "$SHA" HEAD -- "${APP_PATHS[@]}"; then
    echo "ERROR: Application source differs from release"
    exit 1
  fi

  if ! git diff --quiet -- "${APP_PATHS[@]}" ||
     ! git diff --cached --quiet -- "${APP_PATHS[@]}"; then
    echo "ERROR: Uncommitted application changes"
    exit 1
  fi

  if [[ -n "$(git ls-files --others --exclude-standard -- "${APP_PATHS[@]}")" ]]; then
    echo "ERROR: Untracked application files found"
    exit 1
  fi

else
  # Release must exist in the locally fetched Git history.
  # Deployment must never switch the active checkout.
  git cat-file -e "${SHA}^{commit}" || {
    echo "ERROR: Release commit not found locally"
    exit 1
  }

  git merge-base --is-ancestor "$SHA" HEAD || {
    echo "ERROR: Release is not an ancestor of local HEAD"
    exit 1
  }

fi

# Fail closed if runtime deployment configuration differs
# between the image release and the current checkout.
echo "=== VERIFY RELEASE CONFIG COMPATIBILITY ==="

RUNTIME_PATHS=(
  docker-compose.yml
  docker-compose.yaml
  compose.yml
  compose.yaml
  backend/config/settings
  frontend/nginx.conf
)

if ! git diff --quiet "$SHA" HEAD -- "${RUNTIME_PATHS[@]}"; then
  echo "ERROR: Runtime configuration differs from release"
  echo "Review the following files before deployment:"
  git diff --name-only "$SHA" HEAD -- "${RUNTIME_PATHS[@]}"
  exit 1
fi

if ! git diff --quiet -- "${RUNTIME_PATHS[@]}" ||
   ! git diff --cached --quiet -- "${RUNTIME_PATHS[@]}"; then
  echo "ERROR: Uncommitted runtime configuration changes"
  exit 1
fi

echo "RELEASE_CONFIG_COMPATIBLE=YES"

# Save the actual running image references.
OLD_BACKEND="$(docker inspect -f '{{.Config.Image}}' backend)"
OLD_FRONTEND="$(docker inspect -f '{{.Config.Image}}' frontend)"

OLD_BACKEND_ID="$(docker inspect -f '{{.Image}}' backend)"
OLD_FRONTEND_ID="$(docker inspect -f '{{.Image}}' frontend)"

test "$(docker image inspect -f '{{.Id}}' "$OLD_BACKEND")" = "$OLD_BACKEND_ID"
test "$(docker image inspect -f '{{.Id}}' "$OLD_FRONTEND")" = "$OLD_FRONTEND_ID"

echo "ROLLBACK_IMAGE_IDENTITIES=VERIFIED"

echo "Old backend: $OLD_BACKEND"
echo "Old frontend: $OLD_FRONTEND"

export BACKEND_IMAGE_REPOSITORY="$REPO/foodesk-backend"
export FRONTEND_IMAGE_REPOSITORY="$REPO/foodesk-frontend"
export BACKEND_IMAGE_TAG="$SHA"
export FRONTEND_IMAGE_TAG="$SHA"

NEW_BACKEND="$BACKEND_IMAGE_REPOSITORY:$SHA"
NEW_FRONTEND="$FRONTEND_IMAGE_REPOSITORY:$SHA"

if [[ "$IMAGE_SOURCE" == registry ]]; then
  echo "=== VERIFY GITHUB CI RELEASE ==="

  python3 scripts/release/verify-ci.py "$SHA"

  if [[ "$DEPLOY_DRY_RUN" == 1 &&
        "$DEPLOY_PREFLIGHT" == 0 ]]; then
    echo "=== CHECK VERIFIED RELEASE (NO LOAD) ==="
    bash scripts/release/load-release.sh "$SHA" check

    echo "=== VERIFY COMPOSE CONFIG ==="
    docker compose config --quiet

    echo "=== VERIFY DATABASE HEALTH ==="
    test "$(docker inspect -f '{{.State.Health.Status}}' db)" = healthy

    echo "=== REGISTRY DRY-RUN COMPLETED ==="
    echo "Release: $SHA"
    echo "Verified archives: YES"
    echo "Docker images loaded: NO"
    echo "Target-image migration checks: NOT RUN"
    echo "Production containers replaced: NO"
    exit 0
  else
    echo "=== LOAD VERIFIED RELEASE IMAGES ==="
    bash scripts/release/load-release.sh "$SHA" load
  fi
else
  echo "=== USE LOCAL IMAGES ==="
fi

NEW_BACKEND_ID="$(docker image inspect -f '{{.Id}}' "$NEW_BACKEND")"
NEW_FRONTEND_ID="$(docker image inspect -f '{{.Id}}' "$NEW_FRONTEND")"

echo "Backend image ID: $NEW_BACKEND_ID"
echo "Frontend image ID: $NEW_FRONTEND_ID"

docker compose config --quiet

echo "=== DATABASE HEALTH ==="
test "$(docker inspect -f '{{.State.Health.Status}}' db)" = healthy

RECOVERY_GUARD="$BACKUP_DIR/.migration-in-progress"

if [[ -e "$RECOVERY_GUARD" ]]; then
  echo "ERROR: Previous migration requires manual recovery review"
  exit 1
fi

if [[ -e /opt/nginx/maintenance/enabled ]]; then
  echo "ERROR: Production is already in maintenance"
  exit 1
fi

echo "=== VERIFY PRODUCTION IDENTITY ==="

for service in db backend frontend; do
  project="$(docker inspect "$service" \
    --format '{{index .Config.Labels "com.docker.compose.project"}}')"

  test "$project" = food-reservation
done

DB_VOLUME="$(docker inspect db \
  --format '{{range .Mounts}}{{if eq .Destination "/var/lib/postgresql/data"}}{{.Name}}{{end}}{{end}}')"

test "$DB_VOLUME" = food-reservation_postgres_data

echo "PRODUCTION_IDENTITY=VERIFIED"

TASK_PROJECT=food-reservation
TASK_WORKER=celery
TASK_REDIS=redis
# shellcheck source=scripts/release/task-services.sh
source "$SCRIPT_DIR/release/task-services.sh"
task_compose() { docker compose "$@"; }
task_preflight "$NEW_BACKEND" "$OLD_BACKEND_ID"

echo "=== DETECT PRODUCTION DATABASE ROLE STATE ==="

DATABASE_ROLE_STATE="$(docker exec -i db psql \
  -X -q -At \
  -U food_reservation \
  -d food_reservation \
  -v ON_ERROR_STOP=1 \
  < scripts/database/detect-role-state.sql)"

echo "DATABASE_ROLE_STATE=$DATABASE_ROLE_STATE"

BOOTSTRAP_REQUIRED=0

case "$DATABASE_ROLE_STATE" in
  LEGACY)
    if [[ "$DEPLOY_PREFLIGHT" == 1 ]]; then
      echo "ERROR: Bootstrap requires the manual recovery path"
      exit 1
    fi

    if [[ "${PRODUCTION_BOOTSTRAP_APPROVED_SHA:-}" != "$SHA" ]]; then
      echo "ERROR: Production bootstrap requires separate approval"
      exit 1
    fi

    if [[ "${PRODUCTION_MIGRATIONS_APPROVED_SHA:-}" != "$SHA" ]]; then
      echo "ERROR: Bootstrap requires migration approval"
      exit 1
    fi

    BOOTSTRAP_REQUIRED=1

    echo "PRODUCTION_BOOTSTRAP_APPROVAL=GRANTED"
    ;;

  HARDENED)
    docker exec -i db psql \
      -X -q \
      -U food_reservation \
      -d food_reservation \
      -v ON_ERROR_STOP=1 \
      < scripts/database/verify-production.sql

    echo "PRODUCTION_DATABASE_SECURITY=VERIFIED"
    ;;

  *)
    echo "ERROR: Unexpected or incomplete database role state"
    exit 1
    ;;
esac




verify_target_database() {
echo "=== VERIFY RESTRICTED RUNTIME ==="

docker compose run \
  --rm --no-deps --pull never \
  --entrypoint python \
  backend manage.py shell -c '
from django.db import connection

with connection.cursor() as c:
    c.execute("""
        SELECT current_database(),
               current_user,
               session_user
    """)

    assert c.fetchone() == (
        "food_reservation",
        "foodesk_runtime",
        "foodesk_runtime",
    )

    c.execute("""
        SELECT rolsuper,
               rolcreatedb,
               rolcreaterole,
               rolreplication,
               rolbypassrls
        FROM pg_roles
        WHERE rolname = current_user
    """)

    assert not any(c.fetchone())

    c.execute("""
        SELECT has_schema_privilege(
            current_user, %s, %s
        )
    """, ["public", "CREATE"])

    assert c.fetchone() == (False,)

print("PRODUCTION_RUNTIME_ROLE=VERIFIED")
'

echo "=== MIGRATION CHECK ==="

docker compose run --rm \
  --no-deps \
  --pull never \
  --entrypoint python \
  migrator manage.py migrate --plan

PENDING_MIGRATIONS="$(docker compose run \
  --rm --no-deps --pull never \
  --entrypoint python \
  migrator manage.py shell -c '
from django.db import connection
from django.db.migrations.executor import MigrationExecutor

with connection.cursor() as cursor:
    cursor.execute("SELECT current_user, session_user")
    assert cursor.fetchone() == ("foodesk_migrator", "foodesk_migrator")

    cursor.execute("SELECT current_database()")
    assert cursor.fetchone() == ("food_reservation",)

    cursor.execute("""
        SELECT rolsuper,
               rolcreatedb,
               rolcreaterole,
               rolreplication,
               rolbypassrls,
               rolinherit
        FROM pg_roles
        WHERE rolname = current_user
    """)

    assert not any(cursor.fetchone())

    cursor.execute("""
        SELECT has_schema_privilege(
            current_user, %s, %s
        )
    """, ["public", "CREATE"])

    assert cursor.fetchone() == (True,)


executor = MigrationExecutor(connection)
executor.loader.check_consistent_history(connection)
plan = executor.migration_plan(executor.loader.graph.leaf_nodes())

unknown = (
    set(executor.loader.applied_migrations)
    - set(executor.loader.disk_migrations)
)

if unknown:
    raise RuntimeError(
        f"Unknown applied migrations: {sorted(unknown)}"
    )

if any(backwards for _, backwards in plan):
    raise RuntimeError("Reverse migrations are forbidden")

print("PENDING_MIGRATIONS=" + str(len(plan)))
')"

echo "$PENDING_MIGRATIONS"

PENDING_COUNT="$(printf '%s\n' "$PENDING_MIGRATIONS" |
  awk '
    /^PENDING_MIGRATIONS=/ {
      count++
      if ($0 !~ /^PENDING_MIGRATIONS=(0|[1-9][0-9]*)$/) {
        invalid=1
      }
      sub(/^PENDING_MIGRATIONS=/, "")
      value=$0
    }
    END {
      if (count != 1 || invalid) {
        exit 1
      }
      print value
    }
  ')"

if (( PENDING_COUNT > 0 )) &&
   [[ "$DEPLOY_PREFLIGHT" == 0 ]]; then
  if [[ "${PRODUCTION_MIGRATIONS_APPROVED_SHA:-}" != "$SHA" ]]; then
    echo "ERROR: Pending migrations require separate approval"
    exit 1
  fi

  echo "PRODUCTION_MIGRATION_APPROVAL=GRANTED"
fi

}

if (( BOOTSTRAP_REQUIRED )); then
  bash scripts/database/activate-production-roles.sh check
  PENDING_COUNT=0
else
  verify_target_database
fi

if [[ "$DEPLOY_PREFLIGHT" == 1 ]]; then
  echo "PRODUCTION_PENDING_COUNT=$PENDING_COUNT"
  echo "PRODUCTION_PREFLIGHT=SUCCESS"
  echo "DATABASE_MODIFIED=NO"
  echo "PRODUCTION_CONTAINERS_REPLACED=NO"
  exit 0
fi

if [[ "$DEPLOY_DRY_RUN" == 1 ]]; then
  echo "=== DRY-RUN COMPLETED ==="
  echo "Release: $SHA"
  echo "Backend image: $NEW_BACKEND"
  echo "Frontend image: $NEW_FRONTEND"
  echo "No application containers were replaced."
  echo "No database migration was applied."
  exit 0
fi

DEPLOY_STARTED=0
MIGRATION_STARTED=0
MAINTENANCE_STARTED=0
RELEASE_PERSISTENCE_STARTED=0

echo "=== BACKUP DATABASE ==="
mkdir -p "$BACKUP_DIR"

STAMP="$(date -u +%Y%m%d_%H%M%S)"
BACKUP="$BACKUP_DIR/foodesk_predeploy_${STAMP}_${SHA:0:12}.dump"

on_exit() {
  local result=$?
  trap - EXIT
  set +e

  if [[ "$result" -ne 0 && "$DEPLOY_STARTED" -eq 1 ]]; then
    if ! task_stop_worker; then
      echo "CRITICAL: Failed worker could not be stopped; manual recovery required"
      exit "$result"
    fi
  fi

  if [[ "$result" -ne 0 && "${MIGRATION_STARTED:-0}" -eq 1 ]]; then
    echo "CRITICAL: Migration started; automatic application rollback blocked"
    echo "DATABASE_ROLLBACK=NOT_PERFORMED"
    echo "MAINTENANCE_MUST_REMAIN_ENABLED=YES"
    echo "BACKUP: $BACKUP"
    exit "$result"
  fi

  if [[ "$result" -ne 0 && "${MAINTENANCE_STARTED:-0}" -eq 1 ]]; then
    echo "CRITICAL: Maintenance operation failed"
    echo "AUTOMATIC_ROLLBACK=BLOCKED"
    echo "MANUAL_RECOVERY_REQUIRED=YES"
    exit "$result"
  fi

  if [[ "$result" -ne 0 && "${RELEASE_PERSISTENCE_STARTED:-0}" -eq 1 ]]; then
    echo "CRITICAL: Release persistence requires manual verification"
    echo "AUTOMATIC_ROLLBACK=BLOCKED"
    echo "ENV_BACKUP: ${ENV_BACKUP:-unknown}"
    exit "$result"
  fi

  if [[ "$result" -ne 0 && "$DEPLOY_STARTED" -eq 1 ]]; then
    echo "=== DEPLOYMENT FAILED: ATTEMPTING ROLLBACK ==="

    export BACKEND_IMAGE_REPOSITORY="${OLD_BACKEND%:*}"
    export FRONTEND_IMAGE_REPOSITORY="${OLD_FRONTEND%:*}"
    export BACKEND_IMAGE_TAG="${OLD_BACKEND##*:}"
    export FRONTEND_IMAGE_TAG="${OLD_FRONTEND##*:}"

    docker compose up -d \
      --no-deps \
      --no-build \
      --pull never \
      --wait \
      --wait-timeout 120 \
      backend frontend

    rollback_result=$?

    CURRENT_BACKEND_ID="$(docker inspect -f '{{.Image}}' backend 2>/dev/null)"
    CURRENT_FRONTEND_ID="$(docker inspect -f '{{.Image}}' frontend 2>/dev/null)"

    BACKEND_HEALTH="$(docker inspect -f '{{.State.Health.Status}}' backend 2>/dev/null)"
    FRONTEND_HEALTH="$(docker inspect -f '{{.State.Health.Status}}' frontend 2>/dev/null)"

    if [[ "$rollback_result" -eq 0 &&
          "$CURRENT_BACKEND_ID" == "$OLD_BACKEND_ID" &&
          "$CURRENT_FRONTEND_ID" == "$OLD_FRONTEND_ID" &&
          "$BACKEND_HEALTH" == healthy &&
          "$FRONTEND_HEALTH" == healthy ]] &&
          task_restore_worker "$OLD_BACKEND_ID"; then
      echo "ROLLBACK_VERIFIED=YES"
    else
      echo "CRITICAL: Application rollback was not verified"
      echo "Backend health: $BACKEND_HEALTH"
      echo "Frontend health: $FRONTEND_HEALTH"
      echo "Manual intervention required"
    fi
  fi

  if [[ "$result" -ne 0 ]]; then
    echo "Deployment failed."
    echo "Database was NOT restored automatically."
    echo "Backup: $BACKUP"
  fi

  exit "$result"
}

disable_runtime_login() {
  echo "=== DISABLE RUNTIME DATABASE LOGIN ==="

  docker exec db psql \
    -X -q \
    -U food_reservation \
    -d food_reservation \
    -v ON_ERROR_STOP=1 \
    -c "ALTER ROLE foodesk_runtime NOLOGIN;"

  test "$(docker exec db psql \
    -X -q -At \
    -U food_reservation \
    -d food_reservation \
    -v ON_ERROR_STOP=1 \
    -c "SELECT rolcanlogin FROM pg_roles WHERE rolname = 'foodesk_runtime';")" = f

  echo "PRODUCTION_RUNTIME_LOGIN=DISABLED"

}

trap on_exit EXIT


if (( BOOTSTRAP_REQUIRED || PENDING_COUNT > 0 )); then
  (
    set -o noclobber
    printf 'SHA=%s\nBACKUP=%s\n' "$SHA" "$BACKUP" > "$RECOVERY_GUARD"
  )

  MAINTENANCE_STARTED=1

  echo "=== ENABLE PRODUCTION MAINTENANCE ==="

  bash scripts/production-maintenance.sh on

  echo "=== STOP APPLICATION WRITERS ==="

  task_stop_worker
  docker compose stop --timeout 60 frontend backend

  for service in frontend backend; do
    test "$(docker inspect -f '{{.State.Running}}' "$service")" = false
  done

  if (( ! BOOTSTRAP_REQUIRED )); then
    disable_runtime_login
  fi

  echo "=== VERIFY DATABASE CONNECTIONS ==="

  REMAINING_CONNECTIONS="$(docker exec db psql \
    -X -q -At \
    -U food_reservation \
    -d food_reservation \
    -v ON_ERROR_STOP=1 \
    -c "
      SELECT count(*)
      FROM pg_stat_activity
      WHERE datname = current_database()
        AND backend_type = 'client backend'
        AND pid <> pg_backend_pid();
    ")"

  echo "REMAINING_CONNECTIONS=$REMAINING_CONNECTIONS"

  test "$REMAINING_CONNECTIONS" = 0
fi

docker compose exec -T db sh -ec \
  'pg_dump -Fc -U "$POSTGRES_USER" -d "$POSTGRES_DB"' \
  > "$BACKUP"

test -s "$BACKUP"

docker compose exec -T db pg_restore -l \
  < "$BACKUP" > /dev/null

chmod 600 "$BACKUP"

sha256sum "$BACKUP" > "$BACKUP.sha256"
sha256sum -c "$BACKUP.sha256"

echo "PRODUCTION_BACKUP_VERIFIED=YES"

echo "Backup archive checked: $BACKUP"

echo "=== BACKUP PRODUCTION ENVIRONMENT ==="

ENV_BACKUP="${BACKUP}.env.bak"

test -f .env
test ! -L .env

install -m 600 .env "$ENV_BACKUP"

cmp -s .env "$ENV_BACKUP"

echo "PRODUCTION_ENV_BACKUP=VERIFIED"

if (( BOOTSTRAP_REQUIRED )); then

  echo "=== BEGIN PRODUCTION DATABASE BOOTSTRAP ==="

  # Ownership changes are a rollback boundary.
  MIGRATION_STARTED=1

  echo "=== APPLY DATABASE HARDENING ==="

  docker exec -i db psql \
    -X \
    -U food_reservation \
    -d food_reservation \
    -v ON_ERROR_STOP=1 \
    < scripts/database/harden-production.sql

  echo "=== ACTIVATE PRODUCTION DATABASE ROLES ==="

  bash scripts/database/activate-production-roles.sh activate

  echo "=== VERIFY HARDENED DATABASE ==="

  docker exec -i db psql \
    -X -q \
    -U food_reservation \
    -d food_reservation \
    -v ON_ERROR_STOP=1 \
    < scripts/database/verify-production.sql

  verify_target_database

  if (( PENDING_COUNT > 0 )); then
    disable_runtime_login

    test "$(docker exec db psql \
      -X -q -At \
      -U food_reservation \
      -d food_reservation \
      -v ON_ERROR_STOP=1 \
      -c "
        SELECT count(*)
        FROM pg_stat_activity
        WHERE datname = current_database()
          AND backend_type = 'client backend'
          AND pid <> pg_backend_pid();
      ")" = 0
  fi

  echo "PRODUCTION_DATABASE_BOOTSTRAP=SUCCESS"
fi




if (( PENDING_COUNT > 0 )); then
  MIGRATION_STARTED=1

  echo "=== APPLY APPROVED PRODUCTION MIGRATIONS ==="

  docker compose run \
    --rm --no-deps --pull never \
    --entrypoint python \
    migrator manage.py migrate --noinput

  echo "PRODUCTION_MIGRATIONS=SUCCESS"

  echo "=== RESTORE RUNTIME DATABASE LOGIN ==="

  docker exec db psql \
    -X -q \
    -U food_reservation \
    -d food_reservation \
    -v ON_ERROR_STOP=1 \
    -c "ALTER ROLE foodesk_runtime LOGIN;"

  test "$(docker exec db psql \
    -X -q -At \
    -U food_reservation \
    -d food_reservation \
    -v ON_ERROR_STOP=1 \
    -c "SELECT rolcanlogin FROM pg_roles WHERE rolname = 'foodesk_runtime';")" = t

  echo "PRODUCTION_RUNTIME_LOGIN=RESTORED"

fi

echo "=== VERIFY TARGET MIGRATION STATE ==="

docker compose run \
  --rm --no-deps --pull never \
  --entrypoint python \
  backend manage.py migrate --check


echo "=== VERIFY PRODUCTION FINANCIAL INTEGRITY ==="

docker compose run \
  --rm --no-deps --pull never \
  --entrypoint python \
  backend manage.py verify_financial_integrity \
  --expected-database food_reservation \
  --require-runtime-role

echo "PRODUCTION_FINANCIAL_GATE=SUCCESS"

echo "=== DEPLOY APPLICATION ==="
DEPLOY_STARTED=1

task_stop_worker
task_start_broker

docker compose up -d \
  --no-deps \
  --no-build \
  --pull never \
  --wait \
  --wait-timeout 120 \
  backend frontend

echo "=== VERIFY CONTAINERS ==="

for service in db backend frontend; do
  health="$(docker inspect -f '{{.State.Health.Status}}' "$service")"
  echo "$service: $health"

  test "$health" = healthy
done

test "$(docker inspect -f '{{.Image}}' backend)" = "$NEW_BACKEND_ID"
test "$(docker inspect -f '{{.Image}}' frontend)" = "$NEW_FRONTEND_ID"

task_start_worker "$NEW_BACKEND_ID"
task_verify_broker
echo "TASK_SERVICES_DEPLOYED=VERIFIED"

echo "=== PERSIST VERIFIED PRODUCTION RELEASE ==="

if (( ! MAINTENANCE_STARTED )); then
  (
    set -o noclobber
    printf 'SHA=%s\nBACKUP=%s\nPHASE=release-persistence\n' \
      "$SHA" "$BACKUP" > "$RECOVERY_GUARD"
  )
fi

RELEASE_PERSISTENCE_STARTED=1

python3 scripts/persist-production-release.py .env "$SHA"

if (( MAINTENANCE_STARTED )); then
  echo "=== DISABLE PRODUCTION MAINTENANCE ==="

  bash scripts/production-maintenance.sh off

fi

rm -- "$RECOVERY_GUARD"

echo "=== DEPLOYMENT SUCCESSFUL ==="

docker compose ps

echo "Release: $SHA"
echo "Backup: $BACKUP"
