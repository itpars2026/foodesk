#!/usr/bin/env python3
"""Exercise the real deployment rollback handler without Docker access."""

import pathlib
import re
import subprocess
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]
SOURCE = (ROOT / "scripts/deploy-ghcr.sh").read_text()

MATCH = re.search(
    r"^on_exit\(\) \{\n.*?^\}",
    SOURCE,
    flags=re.MULTILINE | re.DOTALL,
)

if not MATCH:
    raise RuntimeError("Rollback handler not found")

HANDLER = MATCH.group(0)

MOCK = r'''
set -u

OLD_BACKEND="ghcr.io/example/backend:old"
OLD_FRONTEND="ghcr.io/example/frontend:old"
OLD_BACKEND_ID="sha256:oldbackend"
OLD_FRONTEND_ID="sha256:oldfrontend"
NEW_BACKEND_ID="sha256:newbackend"
NEW_FRONTEND_ID="sha256:newfrontend"
BACKUP="/tmp/fake-backup.dump"
DEPLOY_STARTED=1

task_stop_worker() { return 0; }
task_restore_worker() { [[ "$MOCK_ROLLBACK_FAILURE" == 0 ]]; }

docker() {
  if [[ "$1" == compose && "$2" == up ]]; then
    [[ "$BACKEND_IMAGE_REPOSITORY" == "ghcr.io/example/backend" ]] || return 2
    [[ "$FRONTEND_IMAGE_REPOSITORY" == "ghcr.io/example/frontend" ]] || return 2
    [[ "$BACKEND_IMAGE_TAG" == old ]] || return 2
    [[ "$FRONTEND_IMAGE_TAG" == old ]] || return 2

    [[ "$MOCK_ROLLBACK_FAILURE" == 0 ]]
    return
  fi

  if [[ "$1" == inspect && "$2" == -f ]]; then
    case "$3:$4" in
      '{{.Image}}:backend') echo "$OLD_BACKEND_ID" ;;
      '{{.Image}}:frontend') echo "$OLD_FRONTEND_ID" ;;
      '{{.State.Health.Status}}:backend') echo healthy ;;
      '{{.State.Health.Status}}:frontend') echo healthy ;;
      *) return 3 ;;
    esac
    return 0
  fi

  return 4
}
'''


class RollbackTests(unittest.TestCase):
    def run_handler(self, failure):
        script = (
            MOCK
            + "\n"
            + HANDLER
            + "\nfalse\non_exit\n"
        )

        return subprocess.run(
            ["bash", "-c", script],
            capture_output=True,
            text=True,
            check=False,
            env={
                "PATH": "/usr/bin:/bin",
                "MOCK_ROLLBACK_FAILURE": str(int(failure)),
            },
            timeout=15,
        )

    def test_migration_failure_blocks_rollback(self):
        script = (
            MOCK
            + "\nMIGRATION_STARTED=1\n"
            + "\n"
            + HANDLER
            + "\nfalse\non_exit\n"
        )

        result = subprocess.run(
            ["bash", "-c", script],
            capture_output=True,
            text=True,
            check=False,
            env={
                "PATH": "/usr/bin:/bin",
                "MOCK_ROLLBACK_FAILURE": "0",
            },
            timeout=15,
        )

        self.assertEqual(result.returncode, 1)
        self.assertIn(
            "automatic application rollback blocked",
            result.stdout,
        )
        self.assertNotIn(
            "ROLLBACK_VERIFIED=YES",
            result.stdout,
        )

    def test_successful_rollback(self):
        result = self.run_handler(False)

        self.assertEqual(result.returncode, 1)
        self.assertIn("ROLLBACK_VERIFIED=YES", result.stdout)
        self.assertNotIn("CRITICAL:", result.stdout)

    def test_failed_rollback_is_reported(self):
        result = self.run_handler(True)

        self.assertEqual(result.returncode, 1)
        self.assertIn(
            "CRITICAL: Application rollback was not verified",
            result.stdout,
        )
        self.assertNotIn("ROLLBACK_VERIFIED=YES", result.stdout)


if __name__ == "__main__":
    unittest.main(verbosity=2)
