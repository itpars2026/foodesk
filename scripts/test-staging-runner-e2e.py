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
    def execute(self, scenario, *, pending=True):
        with tempfile.TemporaryDirectory(
            prefix="foodesk-staging-e2e-"
        ) as directory:
            base = Path(directory)
            repo = base / "repo"
            staging = base / "staging"
            bin_dir = base / "bin"

            (repo / "scripts/release").mkdir(parents=True)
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
                json.dumps({"version": "old", "up_calls": 0})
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
                service: {
                    "image": (
                        f"ghcr.io/itpars2026/foodesk-{service if service != 'migrator' else 'backend'}:{new}"
                    )
                }
                for service in ("backend", "frontend", "migrator")
            },
            "volumes": {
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
            sys.exit("UNEXPECTED_RUN")

        if "--plan" in args:
            print("MOCK_MIGRATION_PLAN")
        elif "--noinput" in args:
            print("MOCK_MIGRATION_APPLIED")
        else:
            sys.exit("UNEXPECTED_MIGRATION_ARGUMENTS")

    elif "exec" in args:
        if "pg_dump" not in " ".join(args):
            sys.exit("UNEXPECTED_EXEC")
        sys.stdout.buffer.write(b"MOCK_DATABASE_BACKUP_CONTENT")

    elif "up" in args:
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
            calls = docker_log.read_text()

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

            backup_files = list((staging / "backups").iterdir())
            dumps = [p for p in backup_files if p.suffix == ".dump"]
            envs = [p for p in backup_files if p.suffix == ".bak"]

            self.assertEqual(len(dumps), 1)
            self.assertEqual(len(envs), 1)
            self.assertGreater(dumps[0].stat().st_size, 0)
            self.assertFalse(
                any(".partial" in p.name for p in backup_files)
            )

            if scenario == "success":
                self.assertEqual(result.returncode, 0, output)
                self.assertIn("STAGING_DEPLOY=SUCCESS", output)
                self.assertEqual(
                    env_file.read_text(),
                    f"STAGING_RELEASE_SHA={NEW_SHA}\n",
                )
                self.assertEqual(state["version"], "new")
                self.assertEqual(state["up_calls"], 1)
                self.assertNotIn("ROLLBACK APPLICATION", output)

            elif scenario in ("deploy_failure", "health_failure"):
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
                self.assertIn(
                    "DATABASE_ROLLBACK=NOT_PERFORMED",
                    output,
                )
                self.assertNotIn("STAGING_DEPLOY=SUCCESS", output)
                self.assertEqual(
                    env_file.read_text(),
                    original_env,
                )
                self.assertEqual(state["version"], "old")
                self.assertEqual(state["up_calls"], 2)

            elif scenario == "rollback_failure":
                self.assertNotEqual(result.returncode, 0, output)
                self.assertIn("MOCK_DEPLOY_FAILURE", output)
                self.assertIn("MOCK_ROLLBACK_FAILURE", output)
                self.assertIn(
                    "APPLICATION_ROLLBACK=FAILED",
                    output,
                )
                self.assertIn(
                    "DATABASE_ROLLBACK=NOT_PERFORMED",
                    output,
                )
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
        self.execute("deploy_failure")

    def test_failed_healthcheck_rolls_back(self):
        self.execute("health_failure")

    def test_failed_rollback_is_reported(self):
        self.execute("rollback_failure")


if __name__ == "__main__":
    unittest.main(verbosity=2)
