#!/usr/bin/env python3
"""Full staging runner tests using stateful, isolated command mocks."""

import json
import os
import subprocess
import tempfile
import unittest
from pathlib import Path

SOURCE = Path(__file__).with_name("deploy-staging-run.sh")
OLD_SHA = "a" * 40
NEW_SHA = "b" * 40
IMAGE_BASE = "ghcr.io/itpars2026/foodesk"


class StagingRunnerE2ETests(unittest.TestCase):
    def execute(self, scenario, *, pending=True, previous_worker=False):
        with tempfile.TemporaryDirectory(
            prefix="foodesk-staging-e2e-"
        ) as directory:
            base = Path(directory)
            repo = base / "repo"
            staging = base / "staging"
            bin_dir = base / "bin"

            (repo / "scripts/release").mkdir(parents=True)
            (repo / "scripts/release/task-services.sh").write_text(
                (SOURCE.parent / "release/task-services.sh").read_text()
            )
            (staging / "backups").mkdir(parents=True)
            bin_dir.mkdir()

            env_file = staging / ".env"
            original_env = f"STAGING_RELEASE_SHA={OLD_SHA}\n"
            env_file.write_text(original_env)

            (staging / "compose.yaml").write_text(
                "name: food-staging\nservices: {}\n"
            )

            for filename in (
                "ensure-release.sh",
                "load-release.sh",
            ):
                (repo / "scripts/release" / filename).write_text(
                    "#!/usr/bin/env bash\n"
                    "set -euo pipefail\n"
                    "echo MOCK_RELEASE_VERIFIED\n"
                )

            (repo / "scripts/release/verify-ci.py").write_text(
                'print("MOCK_CI_AUTHORIZED")\n'
            )

            state_file = base / "docker-state.json"
            state_file.write_text(
                json.dumps({
                    "version": "old",
                    "up_calls": 0,
                    "running": True,
                    "runtime_login": True,
                    "migrated": False,
                    "worker": "old" if previous_worker else None,
                    "worker_running": previous_worker,
                    "redis": previous_worker,
                })
            )

            docker_log = base / "docker-calls.log"

            docker_mock = bin_dir / "docker"
            docker_mock.write_text(r'''#!/usr/bin/env python3
import json
import os
import sys
from pathlib import Path

args = sys.argv[1:]
state_path = Path(os.environ["MOCK_STATE"])
state = json.loads(state_path.read_text())
scenario = os.environ["MOCK_SCENARIO"]
old = os.environ["OLD_SHA"]
new = os.environ["NEW_SHA"]
staging = Path(os.environ["MOCK_STAGING"])

with Path(os.environ["MOCK_DOCKER_LOG"]).open("a") as log:
    log.write(" ".join(args) + "\n")


def save():
    state_path.write_text(json.dumps(state))


def current_sha():
    text = (staging / ".env").read_text()
    for line in text.splitlines():
        if line.startswith("STAGING_RELEASE_SHA="):
            return line.split("=", 1)[1]
    sys.exit("MISSING_STAGING_RELEASE")


if not args:
    sys.exit("EMPTY_DOCKER_COMMAND")

redis_image = "redis:8.2-alpine@sha256:c2f846a0f0768d6b8049518442de3de14b71e07e12a1450fcb2573602ac0dcf3"

if args[0] == "ps":
    if "name=^/food-staging-celery$" in args and state["worker"]:
        print("food-staging-celery")
    if "name=^/food-staging-redis$" in args and state["redis"]:
        print("food-staging-redis")
    sys.exit(0)

if args[:2] == ["image", "inspect"]:
    if args[-1] == redis_image:
        print("sha256:redis-pinned")
    else:
        assert args[-1] == f"ghcr.io/itpars2026/foodesk-backend:{new}"
        print("sha256:new-backend")
    sys.exit(0)

if args[0] == "inspect" and args[-1] in ("food-staging-celery", "food-staging-redis"):
    worker = args[-1] == "food-staging-celery"
    assert state["worker"] if worker else state["redis"]
    command = " ".join(args)
    if "compose.project" in command:
        print("food-staging")
    elif "compose.service" in command:
        print("celery" if worker else "redis")
    elif "State.Running" in command:
        print(str(state["worker_running"] if worker else True).lower())
    elif "Health.Status" in command:
        failed = worker and state["worker"] == "new" and scenario == "worker_failure"
        print("unhealthy" if failed else "healthy")
    elif "{{.Image}}" in command:
        print(f"sha256:{state['worker']}-backend" if worker else "sha256:redis-pinned")
    else:
        sys.exit("UNKNOWN_TASK_INSPECT")
    sys.exit(0)

if args[0] == "compose" and args[-1] == "redis" and "up" in args:
    assert "--no-recreate" in args
    state["redis"] = True
    save()
    sys.exit(0)

if args[0] == "compose" and args[-1] == "celery":
    if "stop" in args:
        state["worker_running"] = False
    elif "rm" in args:
        assert not state["worker_running"]
        state["worker"] = None
    elif "up" in args:
        assert state["redis"]
        state["worker"] = "new" if current_sha() == new else "old"
        state["worker_running"] = True
    else:
        sys.exit("UNKNOWN_WORKER_COMMAND")
    save()
    sys.exit(0)

if args[0] == "inspect":
    names = {
        "db", "backend", "frontend",
        "food-staging-db-1",
        "food-staging-backend-1",
        "food-staging-frontend-1",
    }
    matches = [part for part in args if part in names]
    if len(matches) != 1:
        sys.exit("INVALID_INSPECT_TARGET")

    name = matches[0]
    command = " ".join(args)

    if "Mounts" in command:
        if name == "food-staging-db-1":
            print("foodesk-staging-v2_postgres_data")
        elif name == "db":
            print("food-reservation_postgres_data")
        else:
            sys.exit("INVALID_VOLUME_TARGET")

    elif ".State.Running" in command:
        print(str(state["running"]).lower())

    elif "Health.Status" in command:
        if (
            scenario == "health_failure"
            and name == "food-staging-backend-1"
            and state["version"] == "new"
        ):
            print("unhealthy")
        else:
            print("healthy")

    elif "{{.Config.Image}}" in command:
        if name.startswith("food-staging-"):
            service = name.split("-")[2]
            sha = new if state["version"] == "new" else old
            print(f"ghcr.io/itpars2026/foodesk-{service}:{sha}")
        else:
            print("production-image")

    elif "{{.Image}}" in command:
        service = (
            "backend" if "backend" in name else
            "frontend" if "frontend" in name else "db"
        )
        version = (
            state["version"]
            if name.startswith("food-staging-") else "production"
        )
        print(f"sha256:{version}-{service}")

    else:
        sys.exit("UNEXPECTED_INSPECT_FORMAT")

elif args[0] == "compose":
    if "config" in args:
        print(json.dumps({
            "name": "food-staging",
            "services": {
                **{
                    service: {
                        "image": (
                            f"ghcr.io/itpars2026/foodesk-{service if service != 'migrator' else 'backend'}:{new}"
                        )
                    }
                    for service in ("backend", "frontend", "migrator")
                },
                "celery": {
                    "image": f"ghcr.io/itpars2026/foodesk-backend:{new}",
                    "container_name": "food-staging-celery",
                },
                "redis": {"image": redis_image, "container_name": "food-staging-redis"},
            },
            "volumes": {
                "redis_data": {"name": "food-staging_redis_data"},
                "postgres_data": {
                    "name": "foodesk-staging-v2_postgres_data"
                }
            }
        }))

    elif "run" in args:
        if "verify_financial_integrity" in args:
            assert "backend" in args
            assert "migrator" not in args
            assert "--expected-database" in args
            assert "food_staging" in args
            assert "--require-runtime-role" in args
            assert state["runtime_login"]

            if os.environ["MOCK_PENDING_COUNT"] != "0":
                assert state["migrated"]
                assert not state["running"]
                assert (
                    staging / "backups/.migration-in-progress"
                ).is_file()

            if scenario == "financial_failure":
                sys.exit("MOCK_FINANCIAL_INTEGRITY_FAILURE")

            print("FINANCIAL_INTEGRITY=SUCCESS")
            sys.exit(0)

        if "migrator" not in args or "backend" in args:
            sys.exit("INVALID_MIGRATION_SERVICE")

        if "shell" in args and "-c" in args:
            print("PENDING_MIGRATIONS=" + os.environ.get(
                "MOCK_PENDING_COUNT", "1"
            ))
            sys.exit(0)

        if "migrate" not in args:
            sys.exit("UNEXPECTED_RUN")

        if "--plan" in args:
            print("MOCK_MIGRATION_PLAN")
        elif "--noinput" in args:
            assert not state["running"]
            assert not state["runtime_login"]
            assert (staging / "backups/.migration-in-progress").is_file()

            if scenario == "migration_failure":
                sys.exit("MOCK_MIGRATION_FAILURE")

            state["migrated"] = True
            save()
            print("MOCK_MIGRATION_APPLIED")

        elif "--check" in args:
            assert state["migrated"]
            assert not state["running"]
            assert not state["runtime_login"]

            if scenario == "migration_check_failure":
                sys.exit("MOCK_MIGRATION_CHECK_FAILURE")

            print("MOCK_MIGRATION_CHECKED")

        else:
            sys.exit("UNEXPECTED_MIGRATION_ARGUMENTS")

    elif "stop" in args:
        assert args[-2:] == ["frontend", "backend"]
        assert not state["worker_running"]
        state["running"] = False
        save()

    elif "exec" in args:
        command = " ".join(args)

        if "ALTER ROLE foodesk_runtime NOLOGIN" in command:
            state["runtime_login"] = False
            save()

        elif "ALTER ROLE foodesk_runtime LOGIN;" in command:
            assert state["migrated"]
            state["runtime_login"] = True
            save()

        elif "SELECT rolcanlogin" in command:
            print("t" if state["runtime_login"] else "f")

        elif "current_database() ||" in command:
            print("food_staging:foodesk_staging")

        elif "pg_stat_activity" in command:
            print("1" if scenario == "active_connections" else "0")

        elif "pg_dump" in command:
            if os.environ["MOCK_PENDING_COUNT"] != "0":
                assert not state["running"]
                assert not state["runtime_login"]

            if scenario == "backup_failure":
                sys.exit("MOCK_BACKUP_FAILURE")

            sys.stdout.buffer.write(b"MOCK_DATABASE_BACKUP_CONTENT")

        else:
            sys.exit("UNEXPECTED_EXEC")

    elif "up" in args:
        assert state["runtime_login"]
        state["running"] = True
        state["up_calls"] += 1
        target = current_sha()

        if target == new:
            state["version"] = "new"
            save()
            if scenario in ("deploy_failure", "rollback_failure"):
                sys.exit("MOCK_DEPLOY_FAILURE")

        elif target == old:
            if scenario == "rollback_failure":
                save()
                sys.exit("MOCK_ROLLBACK_FAILURE")
            state["version"] = "old"
            save()

        else:
            sys.exit("INVALID_TARGET_SHA")

        print("MOCK_COMPOSE_UP_SUCCESS")

    else:
        sys.exit("UNEXPECTED_COMPOSE_OPERATION")

else:
    sys.exit("UNEXPECTED_DOCKER_OPERATION")
''')
            docker_mock.chmod(0o755)

            pg_restore_mock = bin_dir / "pg_restore"
            pg_restore_mock.write_text(
                "#!/usr/bin/env bash\n"
                "set -euo pipefail\n"
                'test "${1:-}" = "--list"\n'
                'test -s "$2"\n'
            )
            pg_restore_mock.chmod(0o755)

            curl_mock = bin_dir / "curl"
            curl_mock.write_text(
                "#!/usr/bin/env bash\n"
                "set -euo pipefail\n"
                "echo '{\"status\":\"ok\"}'\n"
            )
            curl_mock.chmod(0o755)

            original = SOURCE.read_text()
            replacements = {
                "ROOT=/opt/food\n": f'ROOT="{repo}"\n',
                "STAGING=/opt/food-staging\n":
                    f'STAGING="{staging}"\n',
                "exec 8>/tmp/foodesk-staging-deploy.lock":
                    f'exec 8>"{base / "deploy.lock"}"',
            }

            for before, after in replacements.items():
                self.assertEqual(original.count(before), 1)
                original = original.replace(before, after, 1)

            runner = base / "runner.sh"
            runner.write_text(original)

            env = os.environ.copy()
            env.update({
                "PATH": f"{bin_dir}:{env['PATH']}",
                "MOCK_STATE": str(state_file),
                "MOCK_DOCKER_LOG": str(docker_log),
                "MOCK_SCENARIO": scenario,
                "MOCK_STAGING": str(staging),
                "OLD_SHA": OLD_SHA,
                "NEW_SHA": NEW_SHA,
                "STAGING_MIGRATIONS_APPROVED_SHA": (
                    NEW_SHA if pending else ""
                ),
                "MOCK_PENDING_COUNT": "1" if pending else "0",
            })

            guard = staging / "backups/.migration-in-progress"

            if scenario == "existing_guard":
                guard.write_text("SHA=previous-release")

            result = subprocess.run(
                ["bash", str(runner), NEW_SHA],
                cwd=repo,
                env=env,
                capture_output=True,
                text=True,
                timeout=45,
                check=False,
            )

            output = result.stdout + result.stderr
            state = json.loads(state_file.read_text())
            calls = (
                docker_log.read_text()
                if docker_log.exists()
                else ""
            )

            if scenario == "existing_guard":
                self.assertNotEqual(result.returncode, 0, output)
                self.assertIn(
                    "STAGING_RECOVERY_REQUIRED=YES",
                    output,
                )
                self.assertEqual(
                    guard.read_text(),
                    "SHA=previous-release",
                )
                self.assertEqual(calls, "")
                self.assertEqual(state["up_calls"], 0)
                return

            if scenario == "financial_failure":
                self.assertNotEqual(result.returncode, 0, output)

                self.assertIn(
                    "MOCK_FINANCIAL_INTEGRITY_FAILURE",
                    output,
                )
                self.assertNotIn(
                    "STAGING_FINANCIAL_GATE=SUCCESS",
                    output,
                )
                self.assertNotIn(
                    "STAGING_DEPLOY=SUCCESS",
                    output,
                )
                self.assertNotIn(
                    "=== UPDATE STAGING RELEASE ===",
                    output,
                )

                self.assertEqual(state["up_calls"], 0)
                self.assertEqual(guard.exists(), pending)
                self.assertEqual(state["runtime_login"], not pending)
                self.assertEqual(state["running"], not pending)
                self.assertEqual(state["migrated"], pending)
                self.assertEqual(env_file.read_text(), original_env)

                if pending:
                    self.assertIn(
                        "APPLICATION_ROLLBACK=BLOCKED",
                        output,
                    )

                return

            early_failures = (
                "active_connections",
                "backup_failure",
                "migration_failure",
                "migration_check_failure",
            )

            if scenario in early_failures:
                self.assertNotEqual(result.returncode, 0, output)
                self.assertTrue(guard.is_file())
                self.assertFalse(state["running"])
                self.assertFalse(state["runtime_login"])
                self.assertEqual(state["up_calls"], 0)
                self.assertEqual(
                    env_file.read_text(),
                    original_env,
                )
                self.assertIn(
                    "APPLICATION_ROLLBACK=BLOCKED",
                    output,
                )
                self.assertIn(
                    "STAGING_RECOVERY_REQUIRED=YES",
                    output,
                )
                self.assertNotIn(
                    "ALTER ROLE foodesk_runtime LOGIN;",
                    calls,
                )
                self.assertNotIn(
                    "=== UPDATE STAGING RELEASE ===",
                    output,
                )

                if scenario in (
                    "active_connections",
                    "backup_failure",
                ):
                    self.assertNotIn(
                        "migrator manage.py migrate --noinput",
                        calls,
                    )
                else:
                    self.assertIn(
                        "DATABASE_ROLLBACK=NOT_PERFORMED",
                        output,
                    )

                self.assertEqual(
                    state["migrated"],
                    scenario == "migration_check_failure",
                )

                if scenario in (
                    "migration_failure",
                    "migration_check_failure",
                ):
                    dumps = list(
                        (staging / "backups").glob("*.dump")
                    )
                    self.assertEqual(len(dumps), 1)
                    self.assertTrue(
                        Path(str(dumps[0]) + ".sha256").is_file()
                    )

                return

            self.assertIn("STAGING_BACKUP_VERIFIED=YES", output)
            self.assertIn("migrator manage.py migrate --plan", calls)

            if pending:
                self.assertIn("MOCK_MIGRATION_APPLIED", output)
                self.assertIn(
                    "migrator manage.py migrate --noinput", calls
                )
            else:
                self.assertIn(
                    "STAGING_MIGRATION_APPROVAL=NOT_REQUIRED", output
                )
                self.assertIn(
                    "STAGING_MIGRATIONS=SKIPPED_NO_PENDING", output
                )
                self.assertNotIn("MOCK_MIGRATION_APPLIED", output)
                self.assertNotIn(
                    "migrator manage.py migrate --noinput", calls
                )
            self.assertNotIn("backend manage.py migrate", calls)

            if pending:
                markers = (
                    "stop frontend backend",
                    "ALTER ROLE foodesk_runtime NOLOGIN",
                    "pg_stat_activity",
                    "pg_dump",
                    "migrator manage.py migrate --noinput",
                    "migrator manage.py migrate --check",
                    "ALTER ROLE foodesk_runtime LOGIN;",
                    "backend manage.py verify_financial_integrity",
                    " up ",
                )

                positions = [
                    calls.index(marker)
                    for marker in markers
                ]

                self.assertEqual(positions, sorted(positions))
            else:
                self.assertNotIn("ALTER ROLE", calls)
                self.assertNotIn("stop frontend backend", calls)

            backup_files = list((staging / "backups").iterdir())
            dumps = [p for p in backup_files if p.suffix == ".dump"]
            envs = [p for p in backup_files if p.suffix == ".bak"]

            self.assertEqual(len(dumps), 1)
            self.assertEqual(len(envs), 1)
            self.assertGreater(dumps[0].stat().st_size, 0)
            self.assertTrue(
                Path(str(dumps[0]) + ".sha256").is_file()
            )
            self.assertFalse(
                any(".partial" in p.name for p in backup_files)
            )

            if scenario == "success":
                self.assertEqual(result.returncode, 0, output)
                self.assertIn("STAGING_DEPLOY=SUCCESS", output)
                self.assertIn(
                    "STAGING_FINANCIAL_GATE=SUCCESS",
                    output,
                )
                self.assertEqual(
                    env_file.read_text(),
                    f"STAGING_RELEASE_SHA={NEW_SHA}\n",
                )
                self.assertEqual(state["version"], "new")
                self.assertEqual(state["up_calls"], 1)
                self.assertEqual(state["worker"], "new")
                self.assertTrue(state["worker_running"])
                self.assertTrue(state["redis"])
                self.assertNotIn("ROLLBACK APPLICATION", output)
                self.assertTrue(state["running"])
                self.assertTrue(state["runtime_login"])
                self.assertFalse(guard.exists())
                self.assertEqual(state["migrated"], pending)

                if pending:
                    self.assertIn(
                        "STAGING_RECOVERY_GUARD=CLEARED",
                        output,
                    )

            elif pending and scenario in (
                "deploy_failure",
                "health_failure",
                "rollback_failure",
                "worker_failure",
            ):
                self.assertNotEqual(result.returncode, 0, output)
                self.assertIn(
                    "APPLICATION_ROLLBACK=BLOCKED",
                    output,
                )
                self.assertIn(
                    "DATABASE_ROLLBACK=NOT_PERFORMED",
                    output,
                )
                self.assertIn(
                    "STAGING_RECOVERY_REQUIRED=YES",
                    output,
                )
                self.assertNotIn(
                    "APPLICATION_ROLLBACK=SUCCESS",
                    output,
                )
                self.assertNotIn(
                    "STAGING_DEPLOY=SUCCESS",
                    output,
                )
                self.assertTrue(guard.is_file())
                self.assertFalse(state["running"])
                self.assertFalse(state["runtime_login"])
                self.assertTrue(state["migrated"])
                self.assertFalse(state["worker_running"])
                self.assertEqual(state["up_calls"], 1)
                self.assertEqual(state["version"], "new")
                self.assertEqual(
                    env_file.read_text(),
                    f"STAGING_RELEASE_SHA={NEW_SHA}\n",
                )

            elif scenario in ("deploy_failure", "health_failure", "worker_failure"):
                self.assertNotEqual(result.returncode, 0, output)

                if scenario == "deploy_failure":
                    self.assertIn("MOCK_DEPLOY_FAILURE", output)
                else:
                    self.assertIn(
                        "=== VERIFY DEPLOYED RELEASE ===",
                        output,
                    )
                    self.assertNotIn(
                        "=== HTTP SMOKE TEST ===",
                        output,
                    )
                self.assertIn(
                    "APPLICATION_ROLLBACK=SUCCESS",
                    output,
                )
                self.assertNotIn(
                    "DATABASE_ROLLBACK=NOT_PERFORMED",
                    output,
                )
                self.assertFalse(guard.exists())
                self.assertNotIn("STAGING_DEPLOY=SUCCESS", output)
                self.assertEqual(
                    env_file.read_text(),
                    original_env,
                )
                self.assertEqual(state["version"], "old")
                self.assertEqual(state["up_calls"], 2)
                self.assertEqual(state["worker"], "old" if previous_worker else None)
                self.assertEqual(state["worker_running"], previous_worker)
                self.assertTrue(state["redis"])

            elif scenario == "rollback_failure":
                self.assertNotEqual(result.returncode, 0, output)
                self.assertIn("MOCK_DEPLOY_FAILURE", output)
                self.assertIn("MOCK_ROLLBACK_FAILURE", output)
                self.assertIn(
                    "APPLICATION_ROLLBACK=FAILED",
                    output,
                )
                self.assertNotIn(
                    "DATABASE_ROLLBACK=NOT_PERFORMED",
                    output,
                )
                self.assertFalse(guard.exists())
                self.assertNotIn("STAGING_DEPLOY=SUCCESS", output)

                # Environment restored, but the application was not.
                self.assertEqual(
                    env_file.read_text(),
                    original_env,
                )
                self.assertEqual(state["version"], "new")
                self.assertEqual(state["up_calls"], 2)

            else:
                self.fail(f"Unknown scenario: {scenario}")

    def test_successful_deployment(self):
        self.execute("success")

    def test_deployment_without_pending_migrations_or_approval(self):
        self.execute("success", pending=False)

    def test_failed_deployment_rolls_back(self):
        self.execute("deploy_failure", pending=False)

    def test_failed_healthcheck_rolls_back(self):
        self.execute("health_failure", pending=False)

    def test_failed_rollback_is_reported(self):
        self.execute("rollback_failure", pending=False)

    def test_deploy_failure_after_migration_fails_closed(self):
        self.execute("deploy_failure")

    def test_health_failure_after_migration_fails_closed(self):
        self.execute("health_failure")

    def test_old_image_rollback_after_migration_is_forbidden(self):
        self.execute("rollback_failure")

    def test_existing_recovery_guard_blocks_deployment(self):
        self.execute("existing_guard")

    def test_active_connections_prevent_migration(self):
        self.execute("active_connections")

    def test_backup_failure_fails_closed(self):
        self.execute("backup_failure")

    def test_migration_failure_fails_closed(self):
        self.execute("migration_failure")

    def test_migration_check_failure_fails_closed(self):
        self.execute("migration_check_failure")

    def test_financial_failure_after_migration_fails_closed(self):
        self.execute("financial_failure")

    def test_financial_failure_without_migration_blocks_deploy(self):
        self.execute("financial_failure", pending=False)


    def test_first_release_worker_failure(self):
        self.execute("worker_failure", pending=False)

    def test_existing_worker_failure_restores_old_worker(self):
        self.execute("worker_failure", pending=False, previous_worker=True)

    def test_existing_worker_stops_before_migration(self):
        self.execute("success", previous_worker=True)

    def test_worker_failure_after_migration_fails_closed(self):
        self.execute("worker_failure", previous_worker=True)


if __name__ == "__main__":
    unittest.main(verbosity=2)
