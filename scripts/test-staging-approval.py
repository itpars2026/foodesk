#!/usr/bin/env python3
"""Regression tests for Staging migration approval."""

import os
import subprocess
import tempfile
import unittest
from pathlib import Path

SOURCE = Path(__file__).with_name("deploy-staging-run.sh")

START = 'echo "=== VERIFY MIGRATION APPROVAL ==="'
END = 'echo "=== BACKUP STAGING DATABASE ==="'

TARGET_SHA = "a" * 40
OTHER_SHA = "b" * 40


class MigrationApprovalTests(unittest.TestCase):
    def test_approval_scenarios(self):
        source = SOURCE.read_text()

        self.assertEqual(source.count(START), 1)
        self.assertEqual(source.count(END), 1)

        gate = source.split(START, 1)[1].split(END, 1)[0]

        scenarios = [
            ("missing", None, False, 1),
            ("empty", "", False, 1),
            ("wrong_sha", OTHER_SHA, False, 1),
            ("correct_sha", TARGET_SHA, True, 1),
            ("no_pending_missing", None, True, 0),
            ("no_pending_wrong_sha", OTHER_SHA, True, 0),
        ]

        with tempfile.TemporaryDirectory() as directory:
            script = Path(directory) / "approval.sh"
            script.write_text(
                "#!/usr/bin/env bash\n"
                "set -euo pipefail\n"
                f'SHA="{TARGET_SHA}"\n'
                + START + gate
                + '\necho "MIGRATION_GATE_PASSED=YES"\n'
            )

            for name, approval, allowed, pending in scenarios:
                with self.subTest(scenario=name):
                    env = os.environ.copy()
                    env["PENDING_COUNT"] = str(pending)
                    env.pop("STAGING_MIGRATIONS_APPROVED_SHA", None)

                    if approval is not None:
                        env["STAGING_MIGRATIONS_APPROVED_SHA"] = approval

                    result = subprocess.run(
                        ["bash", str(script)],
                        env=env,
                        capture_output=True,
                        text=True,
                        timeout=10,
                        check=False,
                    )

                    self.assertEqual(
                        result.returncode == 0,
                        allowed,
                        result.stdout + result.stderr,
                    )

                    marker = (
                        "STAGING_MIGRATION_APPROVAL=NOT_REQUIRED"
                        if pending == 0
                        else "STAGING_MIGRATION_APPROVAL=GRANTED"
                        if allowed
                        else "STAGING_MIGRATION_APPROVAL=DENIED"
                    )
                    self.assertIn(marker, result.stdout)

                    print(f"{name.upper()}=PASS")


if __name__ == "__main__":
    unittest.main(verbosity=2)
