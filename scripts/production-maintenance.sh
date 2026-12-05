#!/usr/bin/env bash

set -Eeuo pipefail

DIR="/opt/nginx/maintenance"
FLAG="$DIR/enabled"

ACTION="${1:-status}"

verify_environment() {
    test -d "$DIR"
    test -r "$DIR/maintenance.html"

    docker exec nginx-proxy \
        test -r /var/www/maintenance/maintenance.html

    docker inspect nginx-proxy \
        --format '{{range .Mounts}}{{println .Source .Destination .RW}}{{end}}' |
        grep -Fxq \
        '/opt/nginx/maintenance /var/www/maintenance false'
}

http_status() {
    curl --noproxy '*' \
        --resolve foodesk.ir:443:127.0.0.1 \
        --connect-timeout 5 \
        --max-time 15 \
        --silent --show-error \
        --output /dev/null \
        --write-out '%{http_code}' \
        "https://foodesk.ir$1"
}

verify_environment

case "$ACTION" in
    on)
        touch "$FLAG"

        test "$(http_status /)" = 503
        test "$(http_status /api/v1/health)" = 503
        test "$(http_status /healthz)" = 200

        echo "MAINTENANCE=ENABLED"
        ;;

    off)
        for service in db backend frontend; do
            test "$(docker inspect \
                -f '{{.State.Health.Status}}' "$service")" \
                = healthy
        done

        rm -f -- "$FLAG"

        if ! (
            test "$(http_status /)" = 200 &&
            test "$(http_status /api/v1/health)" = 200
        ); then
            touch "$FLAG"
            echo "ERROR: Application verification failed"
            echo "MAINTENANCE=RE_ENABLED"
            exit 1
        fi

        echo "MAINTENANCE=DISABLED"
        ;;

    status)
        if [[ -f "$FLAG" ]]; then
            echo "MAINTENANCE=ENABLED"
        else
            echo "MAINTENANCE=DISABLED"
        fi

        echo "WEBSITE_HTTP=$(http_status /)"
        echo "API_HTTP=$(http_status /api/v1/health)"
        echo "PROXY_HTTP=$(http_status /healthz)"
        ;;

    *)
        echo "Usage: $0 {on|off|status}" >&2
        exit 1
        ;;
esac
