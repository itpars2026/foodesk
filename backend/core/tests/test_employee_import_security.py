from django.contrib.auth import get_user
from django.contrib.auth.models import Group
from django.core.exceptions import ValidationError
from django.db import close_old_connections, connection, connections
from django.test import Client, TransactionTestCase

from concurrent.futures import ThreadPoolExecutor
from threading import Barrier, Event
from types import SimpleNamespace
from unittest.mock import patch

from core.excel.imports.employees import EmployeeImportRow
from core.models import Building, CustomUser, Department, Profile
from core.services.employee_import import apply_employee_rows


class EmployeeImportSecurityTests(TransactionTestCase):
    def make_row(
        self,
        username='980001',
        *,
        national_id='0012345678',
        active=True,
        building='2101',
        department='107',
        first_name='',
        last_name='',
    ):
        return EmployeeImportRow(
            row_number=2,
            personnel_number=username,
            national_id=national_id,
            building_number=building,
            department_number=department,
            is_active=active,
            first_name=first_name,
            last_name=last_name,
        )

    def import_user(self, username='980001'):
        apply_employee_rows([self.make_row(username)])
        return CustomUser.objects.get(username=username)

    def test_hashing_runs_outside_atomic_block(self):
        original = CustomUser.set_password
        atomic_states = []

        def observed_hash(user, password):
            atomic_states.append(connection.in_atomic_block)
            return original(user, password)

        self.assertFalse(connection.in_atomic_block)

        with patch.object(
            CustomUser,
            'set_password',
            observed_hash,
        ):
            apply_employee_rows(
                [
                    self.make_row('980001'),
                    self.make_row('980002'),
                ]
            )

        self.assertEqual(atomic_states, [False, False])
        self.assertEqual(CustomUser.objects.count(), 2)

    def test_dry_run_never_hashes_or_writes(self):
        with patch.object(
            CustomUser,
            'set_password',
        ) as hasher:
            count = apply_employee_rows(
                [self.make_row()],
                dry_run=True,
            )

        self.assertEqual(count, 1)
        hasher.assert_not_called()

        self.assertFalse(CustomUser.objects.exists())
        self.assertFalse(Profile.objects.exists())
        self.assertFalse(Building.objects.exists())
        self.assertFalse(Department.objects.exists())

    def test_import_deactivation_revokes_old_session(self):
        user = self.import_user()

        client = Client()
        client.force_login(user)

        original_hash = user.password
        original_version = user.auth_version

        apply_employee_rows(
            [
                self.make_row(active=False),
            ]
        )

        user.refresh_from_db()

        self.assertFalse(user.is_active)
        self.assertEqual(
            user.auth_version,
            original_version + 1,
        )
        self.assertEqual(user.password, original_hash)

        apply_employee_rows(
            [
                self.make_row(active=True),
            ]
        )

        user.refresh_from_db()

        self.assertTrue(user.is_active)
        self.assertEqual(
            user.auth_version,
            original_version + 1,
        )

        request = SimpleNamespace(
            session=client.session,
        )

        self.assertFalse(
            get_user(request).is_authenticated,
        )

    def test_existing_password_roles_and_version_preserved(self):
        user = self.import_user()

        group, _ = Group.objects.get_or_create(
            name='Viewer',
        )
        user.groups.add(group)

        CustomUser.objects.filter(
            pk=user.pk,
        ).update(auth_version=5)

        user.refresh_from_db()

        original_hash = user.password
        original_groups = set(
            user.groups.values_list('pk', flat=True),
        )

        apply_employee_rows(
            [
                self.make_row(
                    national_id='0098765432',
                    first_name='Ali',
                    last_name='Ahmadi',
                    building='2102',
                    department='108',
                ),
            ]
        )

        user.refresh_from_db()

        self.assertEqual(user.password, original_hash)
        self.assertEqual(user.auth_version, 5)
        self.assertEqual(
            set(user.groups.values_list('pk', flat=True)),
            original_groups,
        )

        self.assertEqual(user.first_name, 'Ali')
        self.assertEqual(user.last_name, 'Ahmadi')
        self.assertEqual(
            user.profile.building.number,
            '2102',
        )

    def test_bulk_failure_rolls_back_all_changes(self):
        with (
            patch.object(
                Profile.objects,
                'bulk_create',
                side_effect=RuntimeError(
                    'Simulated profile persistence failure',
                ),
            ),
            self.assertRaisesRegex(
                RuntimeError,
                'Simulated profile persistence failure',
            ),
        ):
            apply_employee_rows(
                [
                    self.make_row(),
                ]
            )

        self.assertFalse(CustomUser.objects.exists())
        self.assertFalse(Profile.objects.exists())
        self.assertFalse(Building.objects.exists())
        self.assertFalse(Department.objects.exists())

    def run_concurrent_imports(self, first, second):
        barrier = Barrier(2, timeout=15)
        original = CustomUser.set_password

        def synchronized_hash(user, password):
            result = original(user, password)
            barrier.wait()
            return result

        def worker(row):
            close_old_connections()

            try:
                apply_employee_rows([row])
                return 'success'
            except ValidationError:
                return 'conflict'
            finally:
                connections.close_all()

        with (
            patch.object(
                CustomUser,
                'set_password',
                synchronized_hash,
            ),
            ThreadPoolExecutor(max_workers=2) as pool,
        ):
            futures = [
                pool.submit(worker, first),
                pool.submit(worker, second),
            ]

            return [future.result(timeout=30) for future in futures]

    def test_concurrent_import_same_employee(self):
        results = self.run_concurrent_imports(
            self.make_row('980001'),
            self.make_row('980001'),
        )

        self.assertCountEqual(
            results,
            ['success', 'conflict'],
        )

        self.assertEqual(CustomUser.objects.count(), 1)
        self.assertEqual(Profile.objects.count(), 1)
        self.assertEqual(Building.objects.count(), 1)
        self.assertEqual(Department.objects.count(), 1)

        user = CustomUser.objects.get(
            username='980001',
        )

        self.assertTrue(
            user.check_password('0012345678'),
        )
        self.assertTrue(
            user.groups.filter(name='Employee').exists(),
        )

    def test_concurrent_missing_references(self):
        results = self.run_concurrent_imports(
            self.make_row('980001'),
            self.make_row('980002'),
        )

        self.assertCountEqual(
            results,
            ['success', 'success'],
        )

        self.assertEqual(CustomUser.objects.count(), 2)
        self.assertEqual(Profile.objects.count(), 2)

        self.assertEqual(
            Building.objects.filter(
                number='2101',
            ).count(),
            1,
        )

        self.assertEqual(
            Department.objects.filter(
                number='107',
            ).count(),
            1,
        )

    def test_concurrent_password_change_preserved(self):
        user = self.import_user('980001')

        hashing_started = Event()
        continue_import = Event()

        original = CustomUser.set_password

        def delayed_hash(target, password):
            if target.username == '980002':
                hashing_started.set()

                if not continue_import.wait(timeout=15):
                    raise RuntimeError(
                        'Import synchronization timed out',
                    )

            return original(target, password)

        def worker():
            close_old_connections()

            try:
                return apply_employee_rows(
                    [
                        self.make_row(
                            '980001',
                            first_name='Updated',
                        ),
                        self.make_row('980002'),
                    ]
                )
            finally:
                connections.close_all()

        with (
            patch.object(
                CustomUser,
                'set_password',
                delayed_hash,
            ),
            ThreadPoolExecutor(max_workers=1) as pool,
        ):
            future = pool.submit(worker)

            try:
                self.assertTrue(
                    hashing_started.wait(timeout=15),
                )

                user.refresh_from_db()
                user.set_password(
                    'Concurrent-Secure-Password-2026',
                )
                user.auth_version += 1
                user.must_change_password = False

                user.save(
                    update_fields=[
                        'password',
                        'auth_version',
                        'must_change_password',
                    ],
                )

                expected_hash = user.password

            finally:
                continue_import.set()

            self.assertEqual(
                future.result(timeout=30),
                2,
            )

        user.refresh_from_db()

        self.assertEqual(user.password, expected_hash)
        self.assertEqual(user.auth_version, 1)
        self.assertFalse(user.must_change_password)
        self.assertEqual(user.first_name, 'Updated')

        self.assertTrue(
            CustomUser.objects.filter(
                username='980002',
            ).exists(),
        )
