#!/usr/bin/env bash
# Shared deployment operations for the Redis broker and single Celery worker.
# Callers supply task_compose(), TASK_PROJECT, TASK_WORKER and TASK_REDIS.

TASK_REDIS_IMAGE='redis:8.2-alpine@sha256:c2f846a0f0768d6b8049518442de3de14b71e07e12a1450fcb2573602ac0dcf3'
TASK_OLD_WORKER=0

task_container_present() {
  local name="$1" found
  found="$(docker ps -a --filter "name=^/${name}$" --format '{{.Names}}')" || return 2
  if [[ -z "$found" ]]; then
    return 1
  fi
  [[ "$found" == "$name" ]] || return 2
}

task_container_identity() {
  local name="$1" service="$2"
  [[ "$(docker inspect -f '{{index .Config.Labels "com.docker.compose.project"}}' "$name")" == "$TASK_PROJECT" ]] &&
  [[ "$(docker inspect -f '{{index .Config.Labels "com.docker.compose.service"}}' "$name")" == "$service" ]]
}

task_verify_worker() {
  local expected_id="$1"
  task_container_identity "$TASK_WORKER" celery &&
  [[ "$(docker inspect -f '{{.Image}}' "$TASK_WORKER")" == "$expected_id" ]] &&
  [[ "$(docker inspect -f '{{.State.Health.Status}}' "$TASK_WORKER")" == healthy ]]
}

task_verify_broker() {
  local expected_id
  expected_id="$(docker image inspect -f '{{.Id}}' "$TASK_REDIS_IMAGE")" || return 1
  task_container_identity "$TASK_REDIS" redis &&
  [[ "$(docker inspect -f '{{.Image}}' "$TASK_REDIS")" == "$expected_id" ]] &&
  [[ "$(docker inspect -f '{{.State.Health.Status}}' "$TASK_REDIS")" == healthy ]]
}

task_preflight() {
  local target_backend="$1" old_backend_id="$2" status

  task_compose config --format json | python3 -c '
import json, sys
c = json.load(sys.stdin)
project, worker, broker, target, redis_image = sys.argv[1:]
s = c["services"]
assert c["name"] == project
assert s["celery"]["container_name"] == worker
assert s["redis"]["container_name"] == broker
assert s["backend"]["image"] == s["celery"]["image"] == target
assert s["redis"]["image"] == redis_image
assert not s["redis"].get("ports") and not s["celery"].get("ports")
assert c["volumes"]["redis_data"]["name"] == f"{project}_redis_data"
' "$TASK_PROJECT" "$TASK_WORKER" "$TASK_REDIS" "$target_backend" "$TASK_REDIS_IMAGE" || return 1

  if ! docker image inspect "$TASK_REDIS_IMAGE" >/dev/null; then
    echo "ERROR: Pinned Redis image is missing; provision it before deployment" >&2
    return 1
  fi

  TASK_OLD_WORKER=0
  if task_container_present "$TASK_WORKER"; then
    task_verify_worker "$old_backend_id" || return 1
    TASK_OLD_WORKER=1
  else
    status=$?
    [[ "$status" == 1 ]] || return 1
  fi

  if task_container_present "$TASK_REDIS"; then
    task_verify_broker || return 1
  else
    status=$?
    [[ "$status" == 1 && "$TASK_OLD_WORKER" == 0 ]] || return 1
  fi
  echo "PREVIOUS_WORKER_PRESENT=$TASK_OLD_WORKER"
  echo "TASK_SERVICES_PREFLIGHT=SUCCESS"
}

task_stop_worker() {
  local status
  if task_container_present "$TASK_WORKER"; then
    task_container_identity "$TASK_WORKER" celery || return 1
    task_compose stop --timeout 120 celery || return 1
    [[ "$(docker inspect -f '{{.State.Running}}' "$TASK_WORKER")" == false ]] || return 1
  else
    status=$?
    [[ "$status" == 1 ]] || return 1
  fi
}

task_worker_quiescent() {
  local status
  if task_container_present "$TASK_WORKER"; then
    task_container_identity "$TASK_WORKER" celery &&
    [[ "$(docker inspect -f '{{.State.Running}}' "$TASK_WORKER")" == false ]]
  else
    status=$?
    [[ "$status" == 1 ]]
  fi
}

task_remove_new_worker() {
  local status
  # Only for a rollback to a release which had no worker.
  if task_container_present "$TASK_WORKER"; then
    task_container_identity "$TASK_WORKER" celery || return 1
    [[ "$(docker inspect -f '{{.State.Running}}' "$TASK_WORKER")" == false ]] || return 1
    task_compose rm -f celery || return 1
  else
    status=$?
    [[ "$status" == 1 ]] || return 1
  fi
  if task_container_present "$TASK_WORKER"; then
    return 1
  else
    status=$?
    [[ "$status" == 1 ]]
  fi
}

task_start_broker() {
  # Redis is persistent infrastructure, not an application release image.
  task_compose up -d --no-deps --no-build --pull never --no-recreate \
    --wait --wait-timeout 90 redis && task_verify_broker
}

task_start_worker() {
  local expected_id="$1"
  task_compose up -d --no-deps --no-build --pull never \
    --wait --wait-timeout 120 celery && task_verify_worker "$expected_id"
}

task_restore_worker() {
  local expected_id="$1"
  if (( TASK_OLD_WORKER )); then
    task_verify_broker && task_start_worker "$expected_id"
  else
    task_remove_new_worker
  fi
}
