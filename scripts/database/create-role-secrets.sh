#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

DIR="${1:?Specify secret directory}"

test -d "$DIR"
test ! -L "$DIR"

for role in runtime migrator; do
    file="$DIR/postgres_${role}_password.txt"

    if [[ -e "$file" || -L "$file" ]]; then
        echo "ERROR: Secret already exists: $file"
        exit 1
    fi
done

TMP="$(mktemp -d)"
trap 'rm -rf -- "$TMP"' EXIT

for role in runtime migrator; do
    name="postgres_${role}_password.txt"

    openssl rand -hex 32 > "$TMP/$name"

    sudo install \
        -o 100 \
        -g 101 \
        -m 0400 \
        "$TMP/$name" \
        "$DIR/$name"

    test "$(stat -c '%a:%u:%g' "$DIR/$name")" \
        = "400:100:101"

    echo "SECRET_CREATED=$name"
done

echo "DATABASE_SECRETS_CREATED=SUCCESS"
