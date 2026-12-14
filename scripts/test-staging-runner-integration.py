#!/usr/bin/env python3
"""Exercise the real staging runner with isolated paths and fake Docker."""

import json
import os
import subprocess
import tempfile
import unittest
from pathlib import Path

SOURCE = Path(__file__).with_name("deploy-staging-run.sh")
OLD_SHA = "a" * 40
NEW_SHA = "b" * 40


class StagingRunnerIntegrationTests(unittest.TestCase):

    def run_scenario(self, approval, *, approved=False, migration_failure=False):
        with tempfile.TemporaryDirectory(
            prefix="foodesk-runner-test-"
        ) as directory:

            base = Path(directory)
            root = base / "repo"
            staging = base / "staging"
            bin_dir = base / "bin"

            root.mkdir()
            staging.mkdir()
            bin_dir.mkdir()
            (staging / "backups").mkdir()

            (root / "scripts/release").mkdir(parents=True)
            (root / "scripts/release/task-services.sh").write_text(
                (SOURCE.parent / "release/task-services.sh").read_text()
            )

            env_file = staging / ".env"
            env_file.write_text(
                f"STAGING_RELEASE_SHA={OLD_SHA}\n"
            )

            (staging / "compose.yaml").write_text(
                "name: food-staging\nservices: {}\n"
            )

            # Fake release verification: no network or registry access.
            for name in ("ensure-release.sh", "load-release.sh"):
                path = root / "scripts/release" / name
                path.write_text(
                    "#!/usr/bin/env bash\n"
                    "set -euo pipefail\n"
                    "echo MOCK_RELEASE_VERIFIED\n"
                )

            (root / "scripts/release/verify-ci.py").write_text(
                'print("MOCK_CI_AUTHORIZED")\n'
            )

            docker_log = base / "docker-calls.log"

            fake_docker = bin_dir / "docker"
            fake_docker.write_text(r'''#!/usr/bin/env python3
import json
import os
import sys
from pathlib import Path

args = sys.argv[1:]

with Path(os.environ["MOCK_DOCKER_LOG"]).open("a") as out:
    out.write(" ".join(args) + "\n")

if args[0] == "ps" or args[:2] == ["image", "inspect"]:
    sys.exit(0)

if args[0] == "inspect":
    known_containers = {
        "db",
        "backend",
        "frontend",
        "food-staging-db-1",
        "food-staging-backend-1",
        "food-staging-frontend-1",
    }

    matches = [arg for arg in args[1:] if arg in known_containers]

    if len(matches) != 1:
        sys.exit("INVALID_INSPECT_TARGET")

    container = matches[0]
    command = " ".join(args)

    if "Mounts" in command:
        if container == "food-staging-db-1":
            print("foodesk-staging-v2_postgres_data")
        elif container == "db":
            print("food-reservation_postgres_data")
        else:
            sys.exit(2)

    elif ".State.Running" in command:
        print("false")

    elif "Health.Status" in command:
        print("healthy")

    elif ".Image" in command:
        print("sha256:mock-old-image")

    elif ".Config.Image" in command:
        print("mock-image")

    else:
        sys.exit(3)

elif args[0] == "compose":
    if "config" in args:
        print(json.dumps({
            "name": "food-staging",
            "services": {
                "celery": {
                    "image": "ghcr.io/itpars2026/foodesk-backend:" + os.environ["TARGET_SHA"],
                    "container_name": "food-staging-celery",
                },
                "redis": {
                    "image": "redis:8.2-alpine@sha256:c2f846a0f0768d6b8049518442de3de14b71e07e12a1450fcb2573602ac0dcf3",
                    "container_name": "food-staging-redis",
                },
                "backend": {
                    "image": (
                        "ghcr.io/itpars2026/foodesk-backend:"
                        + os.environ["TARGET_SHA"]
                    )
                },
                "migrator": {
                    "image": (
                        "ghcr.io/itpars2026/foodesk-backend:"
                        + os.environ["TARGET_SHA"]
                    )
                },
                "frontend": {
                    "image": (
                        "ghcr.io/itpars2026/foodesk-frontend:"
                        + os.environ["TARGET_SHA"]
                    )
                }
            },
            "volumes": {
                "redis_data": {"name": "food-staging_redis_data"},
                "postgres_data": {
                    "name": "foodesk-staging-v2_postgres_data"
                }
            }
        }))

    elif "run" in args:
        if "migrator" not in args or "backend" in args:
            sys.exit("INVALID_MIGRATION_SERVICE")

        if "shell" in args and "-c" in args:
            print("PENDING_MIGRATIONS=" + os.environ.get(
                "MOCK_PENDING_COUNT", "1"
            ))
            sys.exit(0)

        if "migrate" not in args:
            sys.exit("UNEXPECTED_MIGRATION")

        if "--plan" in args:
            print("MOCK_MIGRATION_PLAN")
        elif (
            "--noinput" in args
            and os.environ.get("MOCK_STAGE") == "migration_failure"
        ):
            sys.exit("MOCK_MIGRATION_FAILURE")
        else:
            sys.exit("UNEXPECTED_MIGRATION")

    elif "stop" in args:
        if args[-2:] != ["frontend", "backend"]:
            sys.exit("INVALID_STOP_TARGET")

    elif "exec" in args:
        command = " ".join(args)

        if "ALTER ROLE foodesk_runtime NOLOGIN" in command:
            pass
        elif "SELECT rolcanlogin" in command:
            print("f")
        elif "current_database() ||" in command:
            print("food_staging:foodesk_staging")
        elif "pg_stat_activity" in command:
            print("0")
        elif (
            "pg_dump" in command
            and os.environ.get("MOCK_STAGE") == "migration_failure"
        ):
            sys.stdout.buffer.write(b"MOCK_DATABASE_BACKUP_CONTENT")
        else:
            sys.exit("UNEXPECTED_DOCKER_COMPOSE_OPERATION")

    else:
        sys.exit("UNEXPECTED_DOCKER_COMPOSE_OPERATION")

else:
    sys.exit("UNEXPECTED_DOCKER_COMMAND")
''')
            fake_docker.chmod(0o755)

            fake_pg_restore = bin_dir / "pg_restore"
            fake_pg_restore.write_text(
                "#!/usr/bin/env bash\n"
                "set -euo pipefail\n"
                'test "${1:-}" = "--list"\n'
                'test -s "$2"\n'
                'echo "MOCK_BACKUP_VERIFIED"\n'
            )
            fake_pg_restore.chmod(0o755)

            original = SOURCE.read_text()

            assert original.count(
                "exec 8>/tmp/foodesk-staging-deploy.lock"
            ) == 1

            original = original.replace(
                "exec 8>/tmp/foodesk-staging-deploy.lock",
                f'exec 8>"{base / "deploy.lock"}"',
                1,
            )

            self.assertEqual(original.count("ROOT=/opt/food\n"), 1)
            self.assertEqual(
                original.count("STAGING=/opt/food-staging\n"), 1
            )

            modified = original.replace(
                "ROOT=/opt/food\n",
                f'ROOT="{root}"\n',
                1,
            ).replace(
                "STAGING=/opt/food-staging\n",
                f'STAGING="{staging}"\n',
                1,
            )

            runner = base / "isolated-runner.sh"
            runner.write_text(modified)

            env = os.environ.copy()
            env["PATH"] = f"{bin_dir}:{env['PATH']}"
            env["MOCK_DOCKER_LOG"] = str(docker_log)
            env["TARGET_SHA"] = NEW_SHA
            env["MOCK_STAGE"] = (
                "migration_failure" if migration_failure else "backup_failure"
            )
            env["STAGING_MIGRATIONS_APPROVED_SHA"] = approval

            result = subprocess.run(
                ["bash", str(runner), NEW_SHA],
                cwd=root,
                env=env,
                text=True,
                capture_output=True,
                timeout=30,
                check=False,
            )

            self.assertNotEqual(
                result.returncode, 0,
                result.stdout + result.stderr
            )

            expected_approval = (
                "STAGING_MIGRATION_APPROVAL=GRANTED"
                if approved
                else "STAGING_MIGRATION_APPROVAL=DENIED"
            )

            self.assertIn(
                expected_approval,
                result.stdout,
                result.stderr,
            )
            self.assertIn(
                "MOCK_MIGRATION_PLAN",
                result.stdout,
            )

            if migration_failure:
                self.assertIn(
                    "STAGING_BACKUP_VERIFIED=YES",
                    result.stdout,
                )
                self.assertIn(
                    "=== APPLY STAGING MIGRATIONS ===",
                    result.stdout,
                )
                self.assertIn(
                    "MOCK_MIGRATION_FAILURE",
                    result.stderr,
                )
                self.assertIn(
                    "DATABASE_ROLLBACK=NOT_PERFORMED",
                    result.stdout,
                )
                self.assertNotIn(
                    "=== UPDATE STAGING RELEASE ===",
                    result.stdout,
                )
            elif approved:
                self.assertIn(
                    "=== BACKUP STAGING DATABASE ===",
                    result.stdout,
                )
                self.assertIn(
                    "UNEXPECTED_DOCKER_COMPOSE_OPERATION",
                    result.stderr,
                )
            else:
                self.assertNotIn(
                    "=== BACKUP STAGING DATABASE ===",
                    result.stdout,
                )
            if not migration_failure:
                self.assertNotIn(
                    "=== APPLY STAGING MIGRATIONS ===",
                    result.stdout,
                )

            self.assertEqual(
                env_file.read_text(),
                f"STAGING_RELEASE_SHA={OLD_SHA}\n",
            )

            backup_files = list((staging / "backups").iterdir())

            # Failed or unapproved deployments must never
            # leave a partial or final database backup.
            if migration_failure:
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
            elif approved:
                self.assertEqual(
                    {p.name for p in backup_files},
                    {".migration-in-progress"},
                )
            else:
                self.assertEqual(backup_files, [])

            guard = staging / "backups/.migration-in-progress"

            self.assertEqual(guard.exists(), approved)

            if approved:
                self.assertIn(
                    "APPLICATION_ROLLBACK=BLOCKED",
                    result.stdout,
                )
                self.assertIn(
                    "STAGING_RECOVERY_REQUIRED=YES",
                    result.stdout,
                )
                self.assertIn(
                    "STAGING_RUNTIME_BLOCKED=YES",
                    result.stdout,
                )

            calls = docker_log.read_text()

            if approved:
                self.assertIn("stop frontend backend", calls)
                self.assertIn(
                    "ALTER ROLE foodesk_runtime NOLOGIN",
                    calls,
                )
                self.assertNotIn(
                    "ALTER ROLE foodesk_runtime LOGIN;",
                    calls,
                )
            else:
                self.assertNotIn("stop frontend backend", calls)
                self.assertNotIn("ALTER ROLE", calls)
            self.assertIn("migrator manage.py migrate --plan", calls)
            self.assertNotIn("backend manage.py migrate", calls)
            self.assertNotIn(" up ", f" {calls} ")
            if migration_failure:
                self.assertIn(" exec ", f" {calls} ")
                self.assertIn("migrator manage.py migrate --noinput", calls)
            elif approved:
                self.assertIn(" exec ", f" {calls} ")
                self.assertNotIn("migrate --noinput", calls)
            else:
                self.assertNotIn(" exec ", f" {calls} ")

    def test_missing_approval(self):
        self.run_scenario("")

    def test_wrong_sha_approval(self):
        self.run_scenario("c" * 40)

    def test_approved_sha_backup_failure(self):
        self.run_scenario(NEW_SHA, approved=True)

    def test_migration_failure_after_verified_backup(self):
        self.run_scenario(
            NEW_SHA,
            approved=True,
            migration_failure=True,
        )


if __name__ == "__main__":
    unittest.main(verbosity=2)
