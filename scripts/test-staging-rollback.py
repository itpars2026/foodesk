#!/usr/bin/env python3
"""Exercise staging rollback logic with mocked Docker operations."""

from pathlib import Path
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parent
SOURCE = ROOT / "deploy-staging-run.sh"

START = "on_exit() {"
END = "\ntrap on_exit EXIT"


def extract_rollback():
    content = SOURCE.read_text()

    assert content.count(START) == 1
    assert content.count(END) == 1

    return content.split(START, 1)[1].split(END, 1)[0]


class StagingRollbackTests(unittest.TestCase):
    def run_scenario(self, scenario):
        with tempfile.TemporaryDirectory() as directory:
            staging = Path(directory)
            backup = staging / "previous.env"

            (staging / ".env").write_text(
                "STAGING_RELEASE_SHA=NEW\n"
            )
            backup.write_text(
                "STAGING_RELEASE_SHA=OLD\n"
            )

            rollback = "on_exit() {" + extract_rollback()

            script = r'''
set -Eeuo pipefail

STAGING="$1"
env_backup="$2"
scenario="$3"
backup="$STAGING/test.dump"

OLD_SHA="aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
OLD_BACKEND_IMAGE_ID="sha256:backend-old"
OLD_FRONTEND_IMAGE_ID="sha256:frontend-old"

migration_started=0
maintenance_started=0
deploy_started=1

task_stop_worker() { [[ "$scenario" != worker_stop_failure ]]; }
task_restore_worker() { [[ "$scenario" != worker_restore_failure ]]; }

compose() {
  echo "COMPOSE_CALLED"
  if [[ "$scenario" == compose_failure ]]; then
    return 1
  fi
  return 0
}

restore_staging_env() {
  if [[ "$scenario" == env_restore_failure ]]; then
    return 1
  fi
  command cp "$@"
}

health() {
  return 0
}

docker() {
  local template="$3"
  local container="$4"

  if [[ "$template" == '{{.Image}}' ]]; then
    case "$container" in
      food-staging-backend-1)
        if [[ "$scenario" == wrong_image ]]; then
          echo "sha256:incorrect"
        else
          echo "sha256:backend-old"
        fi
        ;;
      food-staging-frontend-1)
        echo "sha256:frontend-old"
        ;;
    esac
  elif [[ "$template" == '{{.Config.Image}}' ]]; then
    case "$container" in
      food-staging-backend-1)
        echo "ghcr.io/itpars2026/foodesk-backend:$OLD_SHA"
        ;;
      food-staging-frontend-1)
        echo "ghcr.io/itpars2026/foodesk-frontend:$OLD_SHA"
        ;;
    esac
  fi
}

''' + rollback + r'''

set +e
(exit 37)
on_exit
'''

            result = subprocess.run(
                [
                    "bash",
                    "-c",
                    script,
                    "staging-rollback-test",
                    str(staging),
                    str(backup),
                    scenario,
                ],
                text=True,
                capture_output=True,
                timeout=15,
                check=False,
            )

            self.assertEqual(
                result.returncode,
                37,
                result.stdout + result.stderr,
            )

            if scenario in ("env_restore_failure", "worker_stop_failure"):
                self.assertEqual(
                    (staging / ".env").read_text(),
                    "STAGING_RELEASE_SHA=NEW\n",
                )
            else:
                self.assertEqual(
                    (staging / ".env").read_text(),
                    backup.read_text(),
                )

            self.assertNotIn(
                "DATABASE_ROLLBACK=NOT_PERFORMED",
                result.stdout,
            )

            self.assertNotIn(
                "STAGING_RECOVERY_REQUIRED=YES",
                result.stdout,
            )

            return result.stdout

    def test_successful_rollback(self):
        output = self.run_scenario("success")
        self.assertIn("APPLICATION_ROLLBACK=SUCCESS", output)

    def test_wrong_image_id_rejected(self):
        output = self.run_scenario("wrong_image")
        self.assertIn("ROLLBACK VERIFICATION FAILED", output)
        self.assertNotIn("APPLICATION_ROLLBACK=SUCCESS", output)

    def test_env_restore_failure_prevents_compose(self):
        output = self.run_scenario("env_restore_failure")

        self.assertIn(
            "CRITICAL: STAGING ENV RESTORE FAILED",
            output,
        )
        self.assertIn("APPLICATION_ROLLBACK=FAILED", output)
        self.assertNotIn("COMPOSE_CALLED", output)
        self.assertNotIn("APPLICATION_ROLLBACK=SUCCESS", output)

    def test_worker_stop_failure_blocks_rollback(self):
        output = self.run_scenario("worker_stop_failure")
        self.assertIn("STAGING WORKER STOP FAILED", output)
        self.assertIn("APPLICATION_ROLLBACK=FAILED", output)
        self.assertNotIn("COMPOSE_CALLED", output)

    def test_worker_restore_failure_rejected(self):
        output = self.run_scenario("worker_restore_failure")
        self.assertIn("ROLLBACK VERIFICATION FAILED", output)
        self.assertNotIn("APPLICATION_ROLLBACK=SUCCESS", output)

    def test_compose_failure_rejected(self):
        output = self.run_scenario("compose_failure")
        self.assertIn("APPLICATION ROLLBACK FAILED", output)
        self.assertNotIn("APPLICATION_ROLLBACK=SUCCESS", output)


if __name__ == "__main__":
    unittest.main(verbosity=2)
