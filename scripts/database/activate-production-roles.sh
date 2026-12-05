#!/usr/bin/env bash
set -Eeuo pipefail

ACTION="${1:?Specify check or activate}"

LOCK_FILE="/tmp/foodesk-deploy.lock"

if [[ ! -e /proc/$$/fd/9 ]]; then
    echo "ERROR: Deployment lock descriptor is missing"
    exit 1
fi

if [[ ! -f "$LOCK_FILE" ]] ||
   [[ ! /proc/$$/fd/9 -ef "$LOCK_FILE" ]]; then
    echo "ERROR: Invalid deployment lock descriptor"
    exit 1
fi

if ! flock -n 9; then
    echo "ERROR: Deployment lock is unavailable"
    exit 1
fi

echo "PRODUCTION_DEPLOYMENT_LOCK=VERIFIED"


case "$ACTION" in
    check|activate) ;;
    *) exit 1 ;;
esac

read_password() {
    local service="$1"

    docker compose \
        -f docker-compose.yml \
        -f scripts/database/secret-reader.compose.yml \
        run \
        --rm -T --no-deps --pull never \
        --entrypoint python \
        "$service" -c '
import os
import re
from pathlib import Path

path = Path(os.environ["POSTGRES_PASSWORD_FILE"])
password = path.read_text().strip()

if not re.fullmatch(r"[a-f0-9]{64}", password):
    raise SystemExit("Invalid database secret format")

print(password)
print(password)
'
}

admin_sql() {
    docker exec db psql \
        -X -q -At \
        -U food_reservation \
        -d food_reservation \
        -v ON_ERROR_STOP=1 \
        -c "$1"
}

test "$(docker inspect db \
    --format '{{index .Config.Labels "com.docker.compose.project"}}')" \
    = food-reservation

test "$(docker inspect db \
    --format '{{range .Mounts}}{{if eq .Destination "/var/lib/postgresql/data"}}{{.Name}}{{end}}{{end}}')" \
    = food-reservation_postgres_data

for role in runtime migrator; do
    file="secrets/postgres_${role}_password.txt"

    test -f "$file"
    test ! -L "$file"

    test "$(stat -c '%a:%u:%g' "$file")" \
        = "400:100:101"
done

read_password backend >/dev/null
read_password migrator >/dev/null

echo "PRODUCTION_ROLE_SECRETS=VERIFIED"

if [[ "$ACTION" == check ]]; then
    exit 0
fi

test -f /opt/nginx/maintenance/enabled

test -f /opt/food/backups/.migration-in-progress

for service in backend frontend; do
    test "$(docker inspect \
        -f '{{.State.Running}}' "$service")" = false
done

test "$(admin_sql "
    SELECT count(*)
    FROM pg_roles
    WHERE rolname IN (
        'foodesk_runtime',
        'foodesk_migrator'
    )
    AND NOT rolcanlogin;
")" = 2

for role in runtime migrator; do
    service="$role"

    if [[ "$role" == runtime ]]; then
        service=backend
    fi

    read_password "$service" |
        docker exec -i db psql \
            -X -q \
            -U food_reservation \
            -d food_reservation \
            -v ON_ERROR_STOP=1 \
            -c "SET password_encryption = 'scram-sha-256';" \
            -c "\\password foodesk_${role}"

    echo "PASSWORD_CONFIGURED=foodesk_${role}"
done

test "$(admin_sql "
    SELECT count(*)
    FROM pg_authid
    WHERE rolname IN (
        'foodesk_runtime',
        'foodesk_migrator'
    )
    AND rolpassword LIKE 'SCRAM-SHA-256\$%';
")" = 2

admin_sql "
    BEGIN;
    ALTER ROLE foodesk_runtime LOGIN;
    ALTER ROLE foodesk_migrator LOGIN;
    COMMIT;
"

echo "PRODUCTION_ROLE_ACTIVATION=SUCCESS"
