from django.contrib.auth.hashers import check_password
from django.test import SimpleTestCase, override_settings

from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest.mock import patch

from core.services.employee_import_hashing import _cgroup_cpus, prepare_password_hashes, resolve_hash_threads


class EmployeeImportHashingTests(SimpleTestCase):
    def test_visible_cgroup_ancestor_and_fractional_quota(self):
        with TemporaryDirectory() as directory:
            root = Path(directory)
            group = root / 'parent' / 'worker'
            group.mkdir(parents=True)
            membership = root / 'membership'
            membership.write_text('0::/parent/worker\n')
            (root / 'cpu.max').write_text('max 100000\n')
            (group.parent / 'cpu.max').write_text('250000 100000\n')
            (group / 'cpu.max').write_text('400000 100000\n')
            with (
                patch('core.services.employee_import_hashing.CGROUP_ROOT', root),
                patch('core.services.employee_import_hashing.CGROUP_MEMBERSHIP', membership),
            ):
                self.assertEqual(_cgroup_cpus(), 2)
                (group / 'cpu.max').write_text('50000 100000\n')
                self.assertEqual(_cgroup_cpus(), 1)
                (group / 'cpu.max').unlink()
                self.assertEqual(_cgroup_cpus(), 1)

    @patch('core.services.employee_import_hashing.sys.platform', 'linux')
    @patch('core.services.employee_import_hashing._affinity_cpus', return_value=8)
    @patch('core.services.employee_import_hashing._cgroup_cpus', return_value=2)
    def test_auto_and_explicit_respect_cpu_limit(self, _quota, _affinity):
        self.assertEqual(resolve_hash_threads('auto'), 2)
        self.assertEqual(resolve_hash_threads('4'), 2)
        self.assertEqual(resolve_hash_threads('1'), 1)

    @patch('core.services.employee_import_hashing.sys.platform', 'linux')
    @patch('core.services.employee_import_hashing._affinity_cpus', return_value=8)
    @patch('core.services.employee_import_hashing._cgroup_cpus', return_value=1)
    def test_constrained_container_stays_serial(self, _quota, _affinity):
        self.assertEqual(resolve_hash_threads('auto'), 1)

    @override_settings(EMPLOYEE_IMPORT_HASH_THREADS='2')
    @patch('core.services.employee_import_hashing.resolve_hash_threads', return_value=2)
    def test_parallel_hashes_only_new_accounts(self, _threads):
        rows = [
            SimpleNamespace(personnel_number='new-one', national_id='0012345678'),
            SimpleNamespace(personnel_number='existing', national_id='0098765432'),
            SimpleNamespace(personnel_number='new-two', national_id='0012345679'),
        ]
        hashes = prepare_password_hashes(rows, {'existing': 1}, parallel=True)
        self.assertEqual(set(hashes), {'new-one', 'new-two'})
        self.assertTrue(check_password('0012345678', hashes['new-one']))
        self.assertTrue(check_password('0012345679', hashes['new-two']))

    @override_settings(EMPLOYEE_IMPORT_HASH_THREADS='auto')
    @patch('core.services.employee_import_hashing.resolve_hash_threads')
    def test_cli_and_existing_only_skip_parallel_resolution(self, resolver):
        row = SimpleNamespace(personnel_number='existing', national_id='0012345678')
        self.assertEqual(prepare_password_hashes([row], {'existing': 1}, parallel=True), {})
        self.assertTrue(check_password('0012345678', prepare_password_hashes([row], {})['existing']))
        resolver.assert_not_called()
