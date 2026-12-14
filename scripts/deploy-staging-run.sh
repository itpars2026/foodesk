#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

SHA="${1:?Usage: deploy-staging-run.sh RELEASE_SHA}"

[[ "$SHA" =~ ^[0-9a-f]{40}$ ]] || {
  echo "Invalid SHA"
  exit 1
}

ROOT=/opt/food
STAGING=/opt/food-staging
EXPECTED_DB=foodesk-staging-v2_postgres_data
RECOVERY_GUARD="$STAGING/backups/.migration-in-progress"

exec 8>/tmp/foodesk-staging-deploy.lock
flock -n 8 || {
  echo "Another staging operation is running"
  exit 1
}

compose() {
  docker compose \
    -p food-staging \
    -f "$STAGING/compose.yaml" \
    --project-directory "$STAGING" \
    --env-file "$STAGING/.env" \
    "$@"
}

health() {
  local name="$1"
  test "$(docker inspect -f '{{.State.Health.Status}}' "$name")" = healthy
}

staging_sql() {
  compose exec -T db sh -ec '
    test "$POSTGRES_DB" = food_staging
    test "$POSTGRES_USER" = foodesk_staging

    exec psql -X -qAt       -v ON_ERROR_STOP=1       -U "$POSTGRES_USER"       -d "$POSTGRES_DB"       -c "$1"
  ' sh "$1"
}

disable_staging_runtime() {
  staging_sql "ALTER ROLE foodesk_runtime NOLOGIN;" &&
  test "$(staging_sql     "SELECT rolcanlogin FROM pg_roles WHERE rolname = 'foodesk_runtime';")" = f
}

enable_staging_runtime() {
  staging_sql "ALTER ROLE foodesk_runtime LOGIN;" &&
  test "$(staging_sql     "SELECT rolcanlogin FROM pg_roles WHERE rolname = 'foodesk_runtime';")" = t
}

verify_staging_quiescence() {
  local container
  local active_connections

  for container in food-staging-backend-1 food-staging-frontend-1; do
    test "$(docker inspect -f '{{.State.Running}}' "$container")" = false ||
      return 1
  done

  task_worker_quiescent || return 1

  active_connections="$(staging_sql "
    SELECT COUNT(*)
    FROM pg_stat_activity
    WHERE datname = current_database()
      AND backend_type = 'client backend'
      AND pid <> pg_backend_pid();
  ")" || return 1

  test "$active_connections" = 0
}

echo "=== VERIFY ENVIRONMENT ==="

test -f "$STAGING/.env"
test -f "$STAGING/compose.yaml"
test -d "$STAGING/backups"

if [[ -e "$RECOVERY_GUARD" ]]; then
  echo "ERROR: Previous staging migration requires recovery review"
  echo "STAGING_RECOVERY_REQUIRED=YES"
  exit 1
fi

test "$(compose config --format json |
  python3 -c 'import json,sys; print(json.load(sys.stdin)["name"])')" \
  = food-staging

db_volume="$(docker inspect food-staging-db-1 \
  --format '{{range .Mounts}}{{if eq .Destination "/var/lib/postgresql/data"}}{{.Name}}{{end}}{{end}}')"

test "$db_volume" = "$EXPECTED_DB"

production_volume="$(docker inspect db \
  --format '{{range .Mounts}}{{if eq .Destination "/var/lib/postgresql/data"}}{{.Name}}{{end}}{{end}}')"

test "$db_volume" != "$production_volume"

for c in db backend frontend; do
  health "$c"
  health "food-staging-${c}-1"
done

OLD_SHA="$(sed -n 's/^STAGING_RELEASE_SHA=//p' "$STAGING/.env")"

[[ "$OLD_SHA" =~ ^[0-9a-f]{40}$ ]] || {
  echo "Invalid current staging SHA"
  exit 1
}

OLD_BACKEND_IMAGE_ID="$(docker inspect -f '{{.Image}}' food-staging-backend-1)"
OLD_FRONTEND_IMAGE_ID="$(docker inspect -f '{{.Image}}' food-staging-frontend-1)"

echo "CURRENT=$OLD_SHA"
echo "TARGET=$SHA"

echo "=== VERIFY TARGET CI ==="

cd "$ROOT"
python3 scripts/release/verify-ci.py "$SHA"

echo "=== ENSURE VERIFIED RELEASE ==="
bash scripts/release/ensure-release.sh "$SHA"

TASK_PROJECT=food-staging
TASK_WORKER=food-staging-celery
TASK_REDIS=food-staging-redis
# shellcheck source=scripts/release/task-services.sh
source "$ROOT/scripts/release/task-services.sh"
task_compose() { compose "$@"; }
STAGING_RELEASE_SHA="$SHA" task_preflight \
  "ghcr.io/itpars2026/foodesk-backend:$SHA" "$OLD_BACKEND_IMAGE_ID"

if [[ "$OLD_SHA" == "$SHA" ]]; then
  echo "=== SAME RELEASE: NO DEPLOY REQUIRED ==="

  for service in backend frontend; do
    actual="$(docker inspect -f '{{.Config.Image}}' \
      "food-staging-${service}-1")"
    expected="ghcr.io/itpars2026/foodesk-${service}:${SHA}"
    test "$actual" = "$expected"
  done

  echo "=== VERIFY STAGING FINANCIAL INTEGRITY ==="

  STAGING_RELEASE_SHA="$SHA" compose run \
    --rm --no-deps --pull never \
    --entrypoint python \
    backend manage.py verify_financial_integrity \
    --expected-database food_staging \
    --require-runtime-role

  echo "STAGING_FINANCIAL_GATE=SUCCESS"
  task_verify_broker
  task_verify_worker "$OLD_BACKEND_IMAGE_ID"

  echo "STAGING_DEPLOY=ALREADY_CURRENT"
  exit 0
fi

echo "=== LOAD VERIFIED IMAGES ==="
bash scripts/release/load-release.sh "$SHA" load

echo "=== VERIFY TARGET COMPOSE ==="

STAGING_RELEASE_SHA="$SHA" compose --profile migration config --format json |
python3 -c '
import json,sys
c=json.load(sys.stdin)
sha=sys.argv[1]
assert c["name"] == "food-staging"
for service in ("backend","frontend"):
    assert c["services"][service]["image"] == (
        f"ghcr.io/itpars2026/foodesk-{service}:{sha}"
    )
assert c["services"]["migrator"]["image"] == c["services"]["backend"]["image"]
assert c["volumes"]["postgres_data"]["name"] == (
    "foodesk-staging-v2_postgres_data"
)
' "$SHA"

echo "=== TARGET MIGRATION PLAN ==="

STAGING_RELEASE_SHA="$SHA" compose run \
  --rm --no-deps --pull never \
  --entrypoint python \
  migrator manage.py migrate --plan

echo "=== DETECT PENDING MIGRATIONS ==="

PENDING_MIGRATIONS="$(STAGING_RELEASE_SHA="$SHA" compose run \
  --rm --no-deps --pull never \
  --entrypoint python \
  migrator manage.py shell -c '
from django.db import connection
from django.db.migrations.executor import MigrationExecutor

executor = MigrationExecutor(connection)
executor.loader.check_consistent_history(connection)

unknown = (
    set(executor.loader.applied_migrations)
    - set(executor.loader.disk_migrations)
)

if unknown:
    raise RuntimeError(
        f"Unknown applied migrations: {sorted(unknown)}"
    )

plan = executor.migration_plan(
    executor.loader.graph.leaf_nodes()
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

echo "STAGING_PENDING_COUNT=$PENDING_COUNT"

echo "=== VERIFY MIGRATION APPROVAL ==="

[[ "$PENDING_COUNT" =~ ^[0-9]+$ ]]

if (( PENDING_COUNT > 0 )); then
  if [[ "${STAGING_MIGRATIONS_APPROVED_SHA:-}" != "$SHA" ]]; then
    echo "ERROR: Migration approval required for target SHA"
    echo "STAGING_MIGRATION_APPROVAL=DENIED"
    exit 1
  fi

  echo "STAGING_MIGRATION_APPROVAL=GRANTED"
else
  echo "STAGING_MIGRATION_APPROVAL=NOT_REQUIRED"
fi

echo "=== BACKUP STAGING DATABASE ==="

stamp="$(date +%Y%m%d_%H%M%S)"
backup="$STAGING/backups/predeploy-${stamp}-${OLD_SHA:0:12}.dump"
env_backup="$STAGING/backups/env-${stamp}-${OLD_SHA:0:12}.bak"

test ! -e "$backup"
test ! -e "$env_backup"

create_staging_backup() {
  local temp_backup

  temp_backup="$(mktemp "$STAGING/backups/.predeploy.XXXXXXXX.partial")"

  if ! compose exec -T db \
    sh -c 'exec pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' \
    > "$temp_backup"; then
    rm -f -- "$temp_backup"
    echo "ERROR: STAGING_PG_DUMP_FAILED" >&2
    return 1
  fi

  if [[ ! -s "$temp_backup" ]] ||
     ! pg_restore --list "$temp_backup" >/dev/null; then
    rm -f -- "$temp_backup"
    echo "ERROR: STAGING_BACKUP_VALIDATION_FAILED" >&2
    return 1
  fi

  if ! chmod 600 "$temp_backup" ||
     ! mv -n -- "$temp_backup" "$backup"; then
    rm -f -- "$temp_backup"
    echo "ERROR: STAGING_BACKUP_FINALIZATION_FAILED" >&2
    return 1
  fi

  if [[ -e "$temp_backup" ]]; then
    rm -f -- "$temp_backup"
    echo "ERROR: STAGING_BACKUP_FINALIZATION_FAILED" >&2
    return 1
  fi

  echo "STAGING_BACKUP_VERIFIED=YES"
}

migration_started=0
deploy_started=0
maintenance_started=0

restore_staging_env() {
  python3 - "$1" "$2" <<'RESTORE_PY'
import os
import sys
import tempfile
from pathlib import Path

source = Path(sys.argv[1])
target = Path(sys.argv[2])

if not source.is_file() or not target.is_file():
    raise SystemExit("STAGING_ENV_FILE_MISSING")

data = source.read_bytes()
if not data:
    raise SystemExit("EMPTY_STAGING_ENV_BACKUP")

fd, temporary = tempfile.mkstemp(
    prefix=".env.restore.",
    dir=target.parent,
)

try:
    os.fchmod(fd, 0o600)

    with os.fdopen(fd, "wb") as stream:
        stream.write(data)
        stream.flush()
        os.fsync(stream.fileno())

    os.replace(temporary, target)

    dirfd = os.open(target.parent, os.O_RDONLY)
    try:
        os.fsync(dirfd)
    finally:
        os.close(dirfd)
finally:
    if os.path.exists(temporary):
        os.unlink(temporary)
RESTORE_PY
}

on_exit() {
  local result=$?
  trap - EXIT

  if (( result != 0 )); then
    echo "STAGING_DEPLOY_FAILED=$result"

    if (( maintenance_started || migration_started )); then
      echo "=== STAGING FAIL-CLOSED ==="

      if disable_staging_runtime; then
        echo "STAGING_RUNTIME_BLOCKED=YES"
      else
        echo "CRITICAL: STAGING RUNTIME BLOCK FAILED"
      fi

      if ! task_stop_worker; then
        echo "CRITICAL: STAGING WORKER STOP FAILED"
      fi

      if compose stop frontend backend; then
        if verify_staging_quiescence; then
          echo "STAGING_APPLICATION_STOPPED=YES"
        else
          echo "CRITICAL: STAGING QUIESCENCE VERIFICATION FAILED"
        fi
      else
        echo "CRITICAL: STAGING APPLICATION STOP FAILED"
      fi

      echo "APPLICATION_ROLLBACK=BLOCKED"
      echo "STAGING_RECOVERY_REQUIRED=YES"
      echo "RECOVERY_GUARD=$RECOVERY_GUARD"
      echo "BACKUP=$backup"

    elif (( deploy_started )); then
      echo "=== ROLLBACK APPLICATION ==="

      if ! task_stop_worker; then
        echo "CRITICAL: STAGING WORKER STOP FAILED"
        echo "APPLICATION_ROLLBACK=FAILED"
      elif ! restore_staging_env "$env_backup" "$STAGING/.env"; then
        echo "CRITICAL: STAGING ENV RESTORE FAILED"
        echo "APPLICATION_ROLLBACK=FAILED"
      elif compose up -d \
        --no-deps --no-build --pull never \
        --wait --wait-timeout 120 \
        backend frontend; then

        backend_image="$(docker inspect -f '{{.Image}}' food-staging-backend-1 2>/dev/null || true)"
        frontend_image="$(docker inspect -f '{{.Image}}' food-staging-frontend-1 2>/dev/null || true)"

        backend_tag="$(docker inspect -f '{{.Config.Image}}' food-staging-backend-1 2>/dev/null || true)"
        frontend_tag="$(docker inspect -f '{{.Config.Image}}' food-staging-frontend-1 2>/dev/null || true)"

        if health food-staging-backend-1 &&
           health food-staging-frontend-1 &&
           [[ "$backend_image" == "$OLD_BACKEND_IMAGE_ID" ]] &&
           [[ "$frontend_image" == "$OLD_FRONTEND_IMAGE_ID" ]] &&
           [[ "$backend_tag" == "ghcr.io/itpars2026/foodesk-backend:$OLD_SHA" ]] &&
           [[ "$frontend_tag" == "ghcr.io/itpars2026/foodesk-frontend:$OLD_SHA" ]] &&
           task_restore_worker "$OLD_BACKEND_IMAGE_ID"; then
          echo "APPLICATION_ROLLBACK=SUCCESS"
        else
          echo "CRITICAL: ROLLBACK VERIFICATION FAILED"
          echo "APPLICATION_ROLLBACK=FAILED"
        fi
      else
        echo "CRITICAL: APPLICATION ROLLBACK FAILED"
        echo "APPLICATION_ROLLBACK=FAILED"
      fi
    fi

    if (( migration_started )); then
      echo "WARNING: DATABASE MIGRATION MAY HAVE CHANGED DATA"
      echo "DATABASE_ROLLBACK=NOT_PERFORMED"
      echo "BACKUP=$backup"
    fi
  fi

  exit "$result"
}

trap on_exit EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

if (( PENDING_COUNT > 0 )); then
  echo "=== CREATE STAGING RECOVERY GUARD ==="

  (
    set -o noclobber

    printf 'SHA=%s\nOLD_SHA=%s\nBACKUP=%s\nENV_BACKUP=%s\n' \
      "$SHA" "$OLD_SHA" "$backup" "$env_backup" > "$RECOVERY_GUARD"
  )

  maintenance_started=1

  sync -f "$RECOVERY_GUARD"

  echo "=== VERIFY STAGING ADMIN IDENTITY ==="

  test "$(staging_sql     "SELECT current_database() || ':' || current_user;")" \
    = food_staging:foodesk_staging

  echo "=== STOP STAGING APPLICATION ==="

  task_stop_worker
  compose stop frontend backend

  echo "=== BLOCK STAGING RUNTIME ==="

  disable_staging_runtime

  echo "=== VERIFY STAGING QUIESCENCE ==="

  verify_staging_quiescence

  echo "STAGING_QUIESCENCE=VERIFIED"
fi

echo "=== CREATE VERIFIED STAGING BACKUP ==="

create_staging_backup

cp -p "$STAGING/.env" "$env_backup"

sha256sum "$backup" > "$backup.sha256"
sha256sum -c "$backup.sha256"

echo "BACKUP=$backup"

if (( PENDING_COUNT > 0 )); then
  echo "=== APPLY STAGING MIGRATIONS ==="
  migration_started=1

  STAGING_RELEASE_SHA="$SHA" compose run \
    --rm --no-deps --pull never \
    --entrypoint python \
    migrator manage.py migrate --noinput

  echo "=== VERIFY STAGING MIGRATION COMPLETION ==="

  STAGING_RELEASE_SHA="$SHA" compose run \
    --rm --no-deps --pull never \
    --entrypoint python \
    migrator manage.py migrate --check

  echo "=== RESTORE STAGING RUNTIME LOGIN ==="

  enable_staging_runtime

  echo "STAGING_RUNTIME_LOGIN=RESTORED"
else
  echo "STAGING_MIGRATIONS=SKIPPED_NO_PENDING"
fi

echo "=== VERIFY STAGING FINANCIAL INTEGRITY ==="

STAGING_RELEASE_SHA="$SHA" compose run \
  --rm --no-deps --pull never \
  --entrypoint python \
  backend manage.py verify_financial_integrity \
  --expected-database food_staging \
  --require-runtime-role

echo "STAGING_FINANCIAL_GATE=SUCCESS"

echo "=== UPDATE STAGING RELEASE ==="
deploy_started=1

task_stop_worker
task_start_broker

STAGING_ENV="$STAGING/.env" TARGET_SHA="$SHA" python3 - <<'PY'
import os
import re
import tempfile
from pathlib import Path

path = Path(os.environ["STAGING_ENV"])
sha = os.environ["TARGET_SHA"]

text = path.read_text()
pattern = r"^STAGING_RELEASE_SHA=.*$"

if len(re.findall(pattern, text, flags=re.MULTILINE)) != 1:
    raise SystemExit("INVALID_STAGING_ENV")

updated = re.sub(
    pattern,
    f"STAGING_RELEASE_SHA={sha}",
    text,
    count=1,
    flags=re.MULTILINE,
)

fd, temporary = tempfile.mkstemp(dir=path.parent, prefix=".env.")
try:
    os.fchmod(fd, 0o600)
    with os.fdopen(fd, "w") as out:
        out.write(updated)
        out.flush()
        os.fsync(out.fileno())
    os.replace(temporary, path)
finally:
    if os.path.exists(temporary):
        os.unlink(temporary)
PY

echo "=== DEPLOY STAGING APPLICATION ==="

compose up -d \
  --no-deps --no-build --pull never \
  --wait --wait-timeout 120 \
  backend frontend

echo "=== VERIFY DEPLOYED RELEASE ==="

for service in backend frontend; do
  actual="$(docker inspect -f '{{.Config.Image}}' \
    "food-staging-${service}-1")"
  expected="ghcr.io/itpars2026/foodesk-${service}:${SHA}"
  test "$actual" = "$expected"
  health "food-staging-${service}-1"
done

health food-staging-db-1

NEW_BACKEND_IMAGE_ID="$(docker image inspect -f '{{.Id}}' "ghcr.io/itpars2026/foodesk-backend:$SHA")"
test "$(docker inspect -f '{{.Image}}' food-staging-backend-1)" = "$NEW_BACKEND_IMAGE_ID"
task_start_worker "$NEW_BACKEND_IMAGE_ID"
task_verify_broker
echo "TASK_SERVICES_DEPLOYED=VERIFIED"

echo "=== HTTP SMOKE TEST ==="

curl --fail --silent --show-error --max-time 15 \
  http://127.0.0.1:18080/api/v1/health

echo
echo "=== VERIFY PRODUCTION ==="

for c in db backend frontend; do
  health "$c"
done

if (( maintenance_started )); then
  rm -- "$RECOVERY_GUARD"
  maintenance_started=0

  echo "STAGING_RECOVERY_GUARD=CLEARED"
fi

echo "STAGING_DEPLOY=SUCCESS"
echo "RELEASE=$SHA"
echo "BACKUP=$backup"
echo "PRODUCTION_HEALTHY=YES"
