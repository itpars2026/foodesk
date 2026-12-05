#!/usr/bin/env bash
set -Eeuo pipefail

CONTAINER="${1:?Specify recovery container}"
DIR="${2:?Specify secret directory}"

# Production is deliberately forbidden during rehearsal.
test "$CONTAINER" = "foodesk-hardening-test-db"

test -z "$(docker port "$CONTAINER")"

test "$(docker network inspect \
    foodesk-hardening-test-net \
    --format '{{.Internal}}')" = true

for role in runtime migrator; do
    file="$DIR/postgres_${role}_password.txt"

    test -f "$file"
    test ! -L "$file"

    test "$(stat -c '%a:%u:%g' "$file")" \
        = "400:100:101"
done

echo "=== VERIFY INITIAL ROLE STATE ==="

test "$(docker exec "$CONTAINER" psql \
    -X -q -At \
    -U food_reservation \
    -d food_reservation \
    -v ON_ERROR_STOP=1 \
    -c "
        SELECT count(*)
        FROM pg_roles
        WHERE rolname IN (
            'foodesk_runtime',
            'foodesk_migrator'
        )
        AND NOT rolcanlogin;
    ")" = 2

for role in runtime migrator; do
    file="$DIR/postgres_${role}_password.txt"

    sudo python3 - "$file" <<'PY' |
import re
import sys
from pathlib import Path

password = Path(sys.argv[1]).read_text().strip()

if not re.fullmatch(r"[a-f0-9]{64}", password):
    raise SystemExit("Invalid secret format")

print(password)
print(password)
PY
    docker exec -i "$CONTAINER" psql \
        -X -q \
        -U food_reservation \
        -d food_reservation \
        -v ON_ERROR_STOP=1 \
        -c "SET password_encryption = 'scram-sha-256';" \
        -c "\\password foodesk_${role}"

    echo "PASSWORD_CONFIGURED=foodesk_${role}"
done

docker exec "$CONTAINER" psql \
    -X -q \
    -U food_reservation \
    -d food_reservation \
    -v ON_ERROR_STOP=1 \
    -c "
        BEGIN;
        ALTER ROLE foodesk_runtime LOGIN;
        ALTER ROLE foodesk_migrator LOGIN;
        COMMIT;
    "

echo "DATABASE_ROLE_ACTIVATION=SUCCESS"
