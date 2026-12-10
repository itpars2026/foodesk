#!/usr/bin/env python3
"""Production deployment tests using isolated command mocks."""

import os
import subprocess
import tempfile
import unittest
from pathlib import Path

SOURCE = Path(__file__).with_name("deploy-ghcr.sh")
SHA = "b" * 40


class ProductionRunnerTests(unittest.TestCase):

    def test_preflight_has_no_deployment_side_effects(self):
        for scenario, expected_count in (
            ("ordinary_success", 0),
            ("success", 9),
        ):
            with self.subTest(scenario=scenario):
                result = self.execute(scenario, preflight=True)
                output = str(result['output'])
                calls = str(result['calls'])

                self.assertEqual(result['rc'], 0, output)
                self.assertIn(
                    f"PRODUCTION_PENDING_COUNT={expected_count}",
                    output,
                )
                self.assertIn("PRODUCTION_PREFLIGHT=SUCCESS", output)
                self.assertIn("DATABASE_MODIFIED=NO", output)
                self.assertIn(
                    "PRODUCTION_CONTAINERS_REPLACED=NO", output
                )

                for forbidden in (
                    "docker compose up",
                    "docker compose stop",
                    "pg_dump",
                    "migrate --noinput",
                    "maintenance on",
                    "ALTER ROLE",
                    "activate-production-roles activate",
                ):
                    self.assertNotIn(forbidden, calls)

    def test_preflight_fails_closed(self):
        for scenario in (
            "wrong_volume",
            "existing_guard",
            "existing_maintenance",
            "incomplete_roles",
            "database_security_failure",
            "runtime_failure",
            "plan_failure",
            "downgrade",
            "bootstrap_success",
        ):
            with self.subTest(scenario=scenario):
                result = self.execute(scenario, preflight=True)
                output = str(result['output'])
                calls = str(result['calls'])

                self.assertNotEqual(result['rc'], 0, output)
                self.assertNotIn(
                    "PRODUCTION_PREFLIGHT=SUCCESS", output
                )

                for forbidden in (
                    "docker compose up",
                    "docker compose stop",
                    "pg_dump",
                    "migrate --noinput",
                    "maintenance on",
                    "ALTER ROLE",
                ):
                    self.assertNotIn(forbidden, calls)

    def execute(self, scenario, preflight=False):
        with tempfile.TemporaryDirectory(
            prefix="foodesk-production-e2e-"
        ) as directory:

            base = Path(directory)
            repo = base / "repo"
            scripts = repo / "scripts"
            backups = base / "backups"
            maintenance = base / "maintenance"
            binaries = base / "bin"
            log = base / "calls.log"

            for path in (
                scripts / "release",
                backups,
                maintenance,
                binaries,
            ):
                path.mkdir(parents=True)

            log.touch()

            env_file = repo / ".env"

            env_file.write_text(
                "POSTGRES_DB=food_reservation\n"
                "POSTGRES_USER=food_reservation\n"
                "BACKEND_IMAGE_TAG=" + "a" * 40 + "\n"
                "FRONTEND_IMAGE_TAG=" + "a" * 40 + "\n"
            )

            env_file.chmod(0o600)

            (scripts / "persist-production-release.py").write_text(
                SOURCE.with_name(
                    "persist-production-release.py"
                ).read_text()
            )


            guard = backups / ".migration-in-progress"
            flag = maintenance / "enabled"

            if scenario == "existing_guard":
                guard.write_text("RECOVERY_REQUIRED\n")

            if scenario == "existing_maintenance":
                flag.touch()

            source = SOURCE.read_text()

            replacements = {
                'BACKUP_DIR="/opt/food/backups"':
                    f'BACKUP_DIR="{backups}"',

                'exec 9>/tmp/foodesk-deploy.lock':
                    f'exec 9>"{base / "deploy.lock"}"',

                '/opt/nginx/maintenance/enabled':
                    str(flag),
            }

            for old, new in replacements.items():
                self.assertEqual(source.count(old), 1)
                source = source.replace(old, new, 1)

            runner = scripts / "deploy-ghcr.sh"
            runner.write_text(source)

            for name in (
                "load-release.sh",
                "ensure-release.sh",
            ):
                (scripts / "release" / name).write_text(
                    "#!/bin/bash\n"
                    "set -e\n"
                    "echo MOCK_RELEASE_VERIFIED\n"
                )

            (scripts / "release/verify-ci.py").write_text(
                'print("MOCK_CI_VERIFIED")\n'
            )

            if scenario == "ordinary_persistence_failure":
                (scripts / "persist-production-release.py").write_text(
                    'raise SystemExit("MOCK_PERSISTENCE_FAILURE")'
                )

            if scenario == "ordinary_persistence_partial_failure":
                persistence = scripts / "persist-production-release.py"

                persistence.write_text(
                    persistence.read_text()
                    + chr(10)
                    + 'raise SystemExit("MOCK_PARTIAL_PERSISTENCE_FAILURE")'
                    + chr(10)
                )

            database = scripts / "database"
            database.mkdir()

            for filename in (
                "harden-production.sql",
                "detect-role-state.sql",
                "verify-production.sql",
            ):
                (database / filename).write_text(
                    (SOURCE.parent / "database" / filename).read_text()
                )

            (database / "activate-production-roles.sh").write_text(
                r"""#!/bin/bash
set -Eeuo pipefail

echo "activate-production-roles $1" >> "$MOCK_LOG"

case "$1" in
    check)
        test "$MOCK_SCENARIO" != bootstrap_secret_failure
        ;;
    activate)
        test "$MOCK_SCENARIO" != bootstrap_activation_failure
        ;;
    *)
        exit 99
        ;;
esac
"""
            )

            git = binaries / "git"
            git.write_text(r'''#!/bin/bash
set -eu

case "$1" in
    branch) echo main ;;
    rev-parse) echo "$TARGET_SHA" ;;
    merge-base|cat-file|diff|status|ls-files) exit 0 ;;
    *) exit 99 ;;
esac
''')
            git.chmod(0o755)

            (scripts / "production-maintenance.sh").write_text(
                r'''#!/bin/bash
set -eu

echo "maintenance $1" >> "$MOCK_LOG"

case "$1" in
    on)
        touch "$MOCK_FLAG"
        test "$MOCK_SCENARIO" != maintenance_failure
        ;;
    off)
        test "$MOCK_SCENARIO" != reopen_failure
        rm -f "$MOCK_FLAG"
        ;;
    *) exit 99 ;;
esac
'''
            )

            docker = binaries / "docker"

            docker.write_text(r'''#!/usr/bin/env python3
import os
import sys
from pathlib import Path

args = sys.argv[1:]
command = " ".join(args)
scenario = os.environ["MOCK_SCENARIO"]
sha = os.environ["TARGET_SHA"]
old = "a" * 40
state = Path(os.environ["MOCK_STATE"])

with Path(os.environ["MOCK_LOG"]).open("a") as out:
    out.write("docker " + command + "\n")

version = state.read_text() if state.exists() else old

if args[0] == "inspect":
    name = next(
        (x for x in args if x in ("db", "backend", "frontend")),
        None,
    )

    if name is None:
        sys.exit("INVALID_CONTAINER")

    if "Health.Status" in command:
        if (
            scenario == "health_failure"
            and version == sha
            and name == "backend"
        ):
            print("unhealthy")
        else:
            print("healthy")

    elif "compose.project" in command:
        print("food-reservation")

    elif "Mounts" in command:
        print(
            "wrong_volume"
            if scenario == "wrong_volume"
            else "food-reservation_postgres_data"
        )

    elif "State.Running" in command:
        print("false")

    elif "{{.Config.Image}}" in command:
        print(f"ghcr.io/itpars2026/foodesk-{name}:{version}")

    elif "{{.Image}}" in command:
        print(f"sha256:{name}-{version}")

    else:
        sys.exit("UNKNOWN_INSPECT")

elif args[:2] == ["image", "inspect"]:
    image = args[-1]
    service = image.split(":")[0].split("-")[-1]
    tag = image.split(":")[-1]
    print(f"sha256:{service}-{tag}")

elif args[0] == "exec":
    login_state = state.with_suffix(".login")

    if "-i" in args and "psql" in args:
        sql = sys.stdin.read()

        if "THEN 'LEGACY'" in sql:
            if scenario.startswith("bootstrap_"):
                print("LEGACY")
            elif scenario == "incomplete_roles":
                print("INCOMPLETE")
            else:
                print("HARDENED")

        elif "CREATE ROLE foodesk_runtime" in sql:
            if scenario == "bootstrap_hardening_failure":
                sys.exit("MOCK_HARDENING_FAILURE")

            print("PRODUCTION_DATABASE_ROLE_SETUP=SUCCESS")

        elif "DATABASE_SECURITY_VERIFICATION" in sql:
            if scenario == "database_security_failure":
                sys.exit("MOCK_DATABASE_SECURITY_FAILURE")

            print("DATABASE_SECURITY_VERIFICATION=SUCCESS")

        else:
            sys.exit("UNKNOWN_DATABASE_SQL")

    elif "ALTER ROLE foodesk_runtime NOLOGIN" in command:
        if scenario == "login_disable_failure":
            sys.exit("MOCK_LOGIN_DISABLE_FAILURE")

        login_state.write_text("f")

    elif "ALTER ROLE foodesk_runtime LOGIN" in command:
        if scenario == "login_restore_failure":
            sys.exit("MOCK_LOGIN_RESTORE_FAILURE")

        login_state.write_text("t")

    elif "SELECT rolcanlogin" in command:
        print(
            login_state.read_text()
            if login_state.exists()
            else "t"
        )

    elif "pg_stat_activity" in command:
        print("1" if scenario == "active_connection" else "0")
    else:
        sys.exit("UNKNOWN_EXEC")

elif args[0] == "compose":

    if "config" in args:
        pass

    elif "run" in args:
        if "--plan" in args:
            assert "migrator" in args

        elif "MigrationExecutor" in command:
            assert "migrator" in args

            if scenario in (
                "plan_failure",
                "bootstrap_plan_failure",
            ):
                sys.exit("MOCK_PLAN_FAILURE")

            if scenario == "downgrade":
                sys.exit("Unknown applied migrations")

            pending = 0 if scenario.startswith("ordinary") else 9
            print(f"PENDING_MIGRATIONS={pending}")

        elif "--noinput" in args:
            assert "migrator" in args

            if scenario in (
                "migration_failure",
                "bootstrap_migration_failure",
            ):
                sys.exit("MOCK_MIGRATION_FAILURE")

            print("MOCK_MIGRATION_APPLIED")

        elif "verify_financial_integrity" in args:
            assert "backend" in args
            assert "migrator" not in args
            assert "--expected-database" in args
            assert "food_reservation" in args
            assert "--require-runtime-role" in args

            if scenario in (
                "financial_failure",
                "ordinary_financial_failure",
            ):
                sys.exit("MOCK_FINANCIAL_INTEGRITY_FAILURE")

            print("FINANCIAL_INTEGRITY=SUCCESS")

        elif "--check" in args:
            assert "backend" in args

        elif "PRODUCTION_RUNTIME_ROLE" in command:
            if scenario == "runtime_failure":
                sys.exit("MOCK_RUNTIME_FAILURE")

            print("PRODUCTION_RUNTIME_ROLE=VERIFIED")

        else:
            sys.exit("UNKNOWN_RUN")

    elif "stop" in args:
        pass

    elif "exec" in args:
        if "pg_dump" in command:
            if scenario in (
                "backup_failure",
                "bootstrap_backup_failure",
            ):
                sys.exit("MOCK_BACKUP_FAILURE")

            sys.stdout.buffer.write(b"MOCK_DATABASE_BACKUP")

        elif "pg_restore" in command:
            if not sys.stdin.buffer.read():
                sys.exit("EMPTY_BACKUP")

            if scenario == "archive_failure":
                sys.exit("INVALID_BACKUP")

        else:
            sys.exit("UNKNOWN_COMPOSE_EXEC")

    elif "up" in args:
        target = os.environ["BACKEND_IMAGE_TAG"]
        state.write_text(target)

        if (
            target == sha
            and scenario in ("deploy_failure", "ordinary_failure")
        ):
            sys.exit("MOCK_DEPLOY_FAILURE")

    elif "ps" in args:
        pass

    else:
        sys.exit("UNKNOWN_COMPOSE_COMMAND")

else:
    sys.exit("UNKNOWN_DOCKER_COMMAND")
''')
            docker.chmod(0o755)

            approval = SHA

            if scenario == "missing_approval":
                approval = ""

            elif scenario == "wrong_approval":
                approval = "c" * 40

            env = {
                "PATH": f"{binaries}:/usr/bin:/bin",
                "HOME": str(base),
                "TARGET_SHA": SHA,
                "MOCK_LOG": str(log),
                "MOCK_FLAG": str(flag),
                "MOCK_STATE": str(base / "state"),
                "MOCK_SCENARIO": scenario,
                "ALLOW_PRODUCTION_DEPLOY": "true",
                "IMAGE_SOURCE": "registry",
                "DEPLOY_DRY_RUN": "0",
                "PRODUCTION_MIGRATIONS_APPROVED_SHA": approval,
            }

            if preflight:
                env.update({
                    "DEPLOY_PREFLIGHT": "1",
                    "DEPLOY_DRY_RUN": "1",
                    "ALLOW_PRODUCTION_DEPLOY": "false",
                    "PRODUCTION_MIGRATIONS_APPROVED_SHA": "",
                    "PRODUCTION_BOOTSTRAP_APPROVED_SHA": "",
                })

            if scenario.startswith("bootstrap_"):
                env["PRODUCTION_BOOTSTRAP_APPROVED_SHA"] = SHA

                if scenario == "bootstrap_missing_approval":
                    env["PRODUCTION_BOOTSTRAP_APPROVED_SHA"] = ""

                elif scenario == "bootstrap_wrong_approval":
                    env["PRODUCTION_BOOTSTRAP_APPROVED_SHA"] = "c" * 40

                elif scenario == "bootstrap_missing_migration_approval":
                    env["PRODUCTION_MIGRATIONS_APPROVED_SHA"] = ""

            result = subprocess.run(
                ["bash", str(runner), SHA],
                cwd=repo,
                env=env,
                capture_output=True,
                text=True,
                timeout=45,
                check=False,
            )

            return {
                "rc": result.returncode,
                "output": result.stdout + result.stderr,
                "calls": log.read_text(),
                "guard": guard.exists(),
                "env": env_file.read_text(),
                "maintenance": flag.exists(),
            }

    def test_preflight_rejections(self):
        for scenario in (
            "missing_approval",
            "wrong_approval",
            "wrong_volume",
            "runtime_failure",
            "plan_failure",
            "downgrade",
            "existing_guard",
            "incomplete_roles",
            "database_security_failure",
            "bootstrap_missing_approval",
            "existing_maintenance",
        ):
            with self.subTest(scenario=scenario):
                result = self.execute(scenario)

                self.assertNotEqual(
                    result["rc"], 0, result["output"]
                )

                self.assertNotIn(
                    "migrate --noinput", result["calls"]
                )

                self.assertNotIn(
                    "compose stop", result["calls"]
                )

                self.assertNotIn(
                    "compose up", result["calls"]
                )

    def test_failure_before_migration(self):
        for scenario in (
            "maintenance_failure",
            "active_connection",
            "login_disable_failure",
            "backup_failure",
            "archive_failure",
        ):
            with self.subTest(scenario=scenario):
                result = self.execute(scenario)

                self.assertNotEqual(
                    result["rc"], 0, result["output"]
                )

                self.assertTrue(result["guard"])
                self.assertTrue(result["maintenance"])

                self.assertNotIn(
                    "migrate --noinput", result["calls"]
                )

                self.assertNotIn(
                    "compose up", result["calls"]
                )

    def test_failure_after_migration_started(self):
        for scenario in (
            "migration_failure",
            "login_restore_failure",
            "deploy_failure",
            "health_failure",
            "reopen_failure",
        ):
            with self.subTest(scenario=scenario):
                result = self.execute(scenario)

                self.assertNotEqual(
                    result["rc"], 0, result["output"]
                )

                self.assertTrue(result["guard"])
                self.assertTrue(result["maintenance"])

                self.assertIn(
                    "migrate --noinput", result["calls"]
                )

                self.assertNotIn(
                    "ROLLBACK_VERIFIED=YES", result["output"]
                )

                self.assertLessEqual(
                    result["calls"].count("compose up"), 1
                )

    def test_successful_migration_deployment(self):
        result = self.execute("success")

        self.assertEqual(result["rc"], 0, result["output"])
        self.assertFalse(result["guard"])
        self.assertFalse(result["maintenance"])

        self.assertIn(
            f"BACKEND_IMAGE_TAG={SHA}", result["env"]
        )

        self.assertIn(
            f"FRONTEND_IMAGE_TAG={SHA}", result["env"]
        )

        calls = result["calls"]

        steps = (
            "maintenance on",
            "compose stop",
            "ALTER ROLE foodesk_runtime NOLOGIN",
            "pg_dump",
            "pg_restore",
            "migrate --noinput",
            "ALTER ROLE foodesk_runtime LOGIN",
            "migrate --check",
            "backend manage.py verify_financial_integrity",
            "compose up",
            "maintenance off",
        )

        positions = [calls.index(step) for step in steps]

        self.assertEqual(positions, sorted(positions))

    def test_financial_failure_after_migration(self):
        result = self.execute("financial_failure")

        self.assertNotEqual(result["rc"], 0, result["output"])
        self.assertTrue(result["guard"])
        self.assertTrue(result["maintenance"])

        self.assertIn(
            "MOCK_FINANCIAL_INTEGRITY_FAILURE",
            result["output"],
        )
        self.assertIn("migrate --noinput", result["calls"])
        self.assertNotIn("compose up", result["calls"])
        self.assertNotIn("maintenance off", result["calls"])

        self.assertNotIn(
            "PRODUCTION_FINANCIAL_GATE=SUCCESS",
            result["output"],
        )

    def test_financial_failure_without_migration(self):
        result = self.execute("ordinary_financial_failure")

        self.assertNotEqual(result["rc"], 0, result["output"])
        self.assertFalse(result["guard"])
        self.assertFalse(result["maintenance"])

        self.assertIn(
            "MOCK_FINANCIAL_INTEGRITY_FAILURE",
            result["output"],
        )
        self.assertNotIn("compose up", result["calls"])
        self.assertNotIn("migrate --noinput", result["calls"])

    def test_ordinary_deployment(self):
        result = self.execute("ordinary_success")

        self.assertEqual(result["rc"], 0, result["output"])
        self.assertIn(
            "PRODUCTION_FINANCIAL_GATE=SUCCESS",
            result["output"],
        )
        self.assertFalse(result["guard"])
        self.assertFalse(result["maintenance"])
        self.assertNotIn("migrate --noinput", result["calls"])
        self.assertNotIn("maintenance on", result["calls"])

    def test_release_persistence_failure(self):
        result = self.execute("ordinary_persistence_failure")

        self.assertTrue(result["guard"])

        self.assertNotEqual(
            result["rc"], 0, result["output"]
        )

        self.assertIn(
            "MOCK_PERSISTENCE_FAILURE", result["output"]
        )

        self.assertIn(
            "AUTOMATIC_ROLLBACK=BLOCKED",
            result["output"],
        )

        self.assertEqual(
            result["calls"].count("compose up"), 1
        )

        self.assertIn(
            "BACKEND_IMAGE_TAG=" + "a" * 40,
            result["env"],
        )

    def test_partial_release_persistence_failure(self):
        result = self.execute(
            "ordinary_persistence_partial_failure"
        )

        self.assertNotEqual(
            result["rc"], 0, result["output"]
        )

        self.assertTrue(result["guard"])

        self.assertIn(
            "MOCK_PARTIAL_PERSISTENCE_FAILURE",
            result["output"],
        )

        self.assertIn(
            "AUTOMATIC_ROLLBACK=BLOCKED",
            result["output"],
        )

        self.assertEqual(
            result["calls"].count("compose up"), 1
        )

        self.assertIn(
            f"BACKEND_IMAGE_TAG={SHA}",
            result["env"],
        )

    def test_bootstrap_preflight_rejections(self):
        for scenario in (
            "bootstrap_missing_approval",
            "bootstrap_wrong_approval",
            "bootstrap_missing_migration_approval",
            "bootstrap_secret_failure",
        ):
            with self.subTest(scenario=scenario):
                result = self.execute(scenario)

                self.assertNotEqual(
                    result["rc"], 0, result["output"]
                )

                self.assertFalse(result["guard"])
                self.assertFalse(result["maintenance"])

                self.assertNotIn(
                    "compose stop", result["calls"]
                )

                self.assertNotIn(
                    "activate-production-roles activate",
                    result["calls"],
                )

                self.assertNotIn(
                    "migrate --noinput", result["calls"]
                )

    def test_bootstrap_backup_failure(self):
        result = self.execute("bootstrap_backup_failure")

        self.assertNotEqual(
            result["rc"], 0, result["output"]
        )

        self.assertTrue(result["guard"])
        self.assertTrue(result["maintenance"])

        self.assertNotIn(
            "=== APPLY DATABASE HARDENING ===",
            result["output"],
        )

    def test_bootstrap_fail_closed(self):
        for scenario in (
            "bootstrap_hardening_failure",
            "bootstrap_activation_failure",
            "bootstrap_plan_failure",
            "bootstrap_migration_failure",
        ):
            with self.subTest(scenario=scenario):
                result = self.execute(scenario)

                self.assertNotEqual(
                    result["rc"], 0, result["output"]
                )

                self.assertTrue(result["guard"])
                self.assertTrue(result["maintenance"])

                self.assertIn(
                    "automatic application rollback blocked",
                    result["output"],
                )

                self.assertNotIn(
                    "compose up", result["calls"]
                )

                self.assertNotIn(
                    "maintenance off", result["calls"]
                )

    def test_successful_bootstrap(self):
        result = self.execute("bootstrap_success")

        self.assertEqual(
            result["rc"], 0, result["output"]
        )

        self.assertFalse(result["guard"])
        self.assertFalse(result["maintenance"])

        self.assertIn(
            "PRODUCTION_DATABASE_BOOTSTRAP=SUCCESS",
            result["output"],
        )

        self.assertIn(
            f"BACKEND_IMAGE_TAG={SHA}",
            result["env"],
        )

        self.assertIn(
            f"FRONTEND_IMAGE_TAG={SHA}",
            result["env"],
        )

        steps = (
            "activate-production-roles check",
            "maintenance on",
            "compose stop",
            "pg_dump",
            "pg_restore",
            "activate-production-roles activate",
            "migrator manage.py migrate --plan",
            "ALTER ROLE foodesk_runtime NOLOGIN",
            "migrate --noinput",
            "ALTER ROLE foodesk_runtime LOGIN",
            "compose up",
            "maintenance off",
        )

        positions = [
            result["calls"].index(step)
            for step in steps
        ]

        self.assertEqual(
            positions, sorted(positions)
        )

    def test_ordinary_deployment_rollback(self):
        result = self.execute("ordinary_failure")

        self.assertNotEqual(result["rc"], 0, result["output"])

        self.assertIn(
            "ROLLBACK_VERIFIED=YES", result["output"]
        )

        self.assertEqual(
            result["calls"].count("compose up"), 2
        )


if __name__ == "__main__":
    unittest.main(verbosity=2)
