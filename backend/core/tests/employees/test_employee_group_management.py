from django.contrib.admin.models import LogEntry
from django.contrib.auth.models import Group, Permission
from django.db import connection, connections, transaction
from django.test import Client, TestCase, TransactionTestCase
from django.urls import reverse

from concurrent.futures import ThreadPoolExecutor
from queue import Queue
from time import monotonic, sleep
from unittest.mock import patch

from core.models import CustomUser
from core.roles import EMPLOYEE_ROLE, HR_FOOD_ROLE, VIEWER_ROLE
from core.tests.employees.test_employee_api import create_hr_food_user


class EmployeeGroupManagementTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.admin = CustomUser.objects.create_superuser(username='group-admin', password='Test-password!123')
        cls.hr = create_hr_food_user()
        cls.employee = CustomUser.objects.create_user(username='group-employee', password='Test-password!123')
        cls.base = Group.objects.get(name=EMPLOYEE_ROLE)
        cls.hr_group = Group.objects.get(name=HR_FOOD_ROLE)
        cls.viewer = Group.objects.get(name=VIEWER_ROLE)
        cls.custom = Group.objects.create(name='Finance')
        cls.employee.groups.add(cls.base, cls.viewer)

    def setUp(self):
        self.client.force_login(self.admin)

    def url(self, target=None):
        return reverse('employee-groups', kwargs={'pk': (target or self.employee).pk})

    def change(self, add=(), remove=(), target=None):
        return self.client.patch(
            self.url(target),
            {'add_group_ids': list(add), 'remove_group_ids': list(remove)},
            content_type='application/json',
        )

    def memberships(self):
        return set(self.employee.groups.values_list('pk', flat=True))

    def test_list_and_update_all_groups(self):
        response = self.client.get(self.url())
        self.assertEqual(response.status_code, 200)
        options = {g['id']: g for g in response.json()['groups']}
        self.assertTrue(options[self.base.pk]['selected'])
        self.assertFalse(options[self.base.pk]['removable'])
        self.assertFalse(options[self.hr_group.pk]['selected'])
        before = CustomUser.objects.values().get(pk=self.employee.pk)
        response = self.change([self.hr_group.pk, self.custom.pk], [self.viewer.pk])
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(self.memberships(), {self.base.pk, self.hr_group.pk, self.custom.pk})
        self.assertEqual(CustomUser.objects.values().get(pk=self.employee.pk), before)
        self.assertEqual(LogEntry.objects.filter(object_id=str(self.employee.pk)).count(), 1)
        self.assertEqual(self.change([], [self.hr_group.pk, self.custom.pk]).status_code, 200)
        self.assertEqual(self.memberships(), {self.base.pk})

    def test_hr_and_custom_editor_denied(self):
        editor = CustomUser.objects.create_user(username='group-editor', must_change_password=False)
        editor.user_permissions.add(
            Permission.objects.get(content_type__app_label='core', codename='change_customuser')
        )
        for actor in (self.hr, editor, self.employee):
            self.client.force_login(actor)
            self.assertEqual(self.client.get(self.url()).status_code, 403)
            self.assertEqual(self.change([self.hr_group.pk]).status_code, 403)
        self.assertEqual(self.memberships(), {self.base.pk, self.viewer.pk})

    def test_protected_accounts_denied(self):
        self.assertEqual(self.change([self.viewer.pk], target=self.admin).status_code, 403)
        CustomUser.objects.filter(pk=self.employee.pk).update(is_superuser=True)
        self.assertEqual(self.client.get(self.url()).status_code, 403)
        self.assertEqual(self.change([self.hr_group.pk]).status_code, 403)
        CustomUser.objects.filter(pk=self.employee.pk).update(is_superuser=False)
        self.employee.user_permissions.add(
            Permission.objects.get(content_type__app_label='core', codename='view_customuser')
        )
        self.assertEqual(self.change([self.hr_group.pk]).status_code, 403)

    def test_invalid_changes_are_atomic(self):
        cases = [
            ([self.custom.pk], [self.base.pk]),
            ([99999999], [self.viewer.pk]),
            ([self.viewer.pk], [self.viewer.pk]),
            ([self.custom.pk, self.custom.pk], []),
            ([True], []),
        ]
        for add, remove in cases:
            with self.subTest(add=add, remove=remove):
                self.assertEqual(self.change(add, remove).status_code, 400)
                self.assertEqual(self.memberships(), {self.base.pk, self.viewer.pk})
        self.assertFalse(LogEntry.objects.filter(object_id=str(self.employee.pk)).exists())

    def test_noop_preserves_memberships_and_skips_audit(self):
        self.assertEqual(self.change([self.viewer.pk], []).status_code, 200)
        self.assertEqual(self.memberships(), {self.base.pk, self.viewer.pk})
        self.assertFalse(LogEntry.objects.filter(object_id=str(self.employee.pk)).exists())

    def test_audit_failure_rolls_back(self):
        with (
            patch('core.views.employees.LogEntry.objects.create', side_effect=RuntimeError('audit failed')),
            self.assertRaises(RuntimeError),
        ):
            self.change([self.hr_group.pk], [self.viewer.pk])
        self.assertEqual(self.memberships(), {self.base.pk, self.viewer.pk})

    def test_staff_memberships_can_be_managed(self):
        CustomUser.objects.filter(
            pk=self.employee.pk,
        ).update(is_staff=True)

        before = CustomUser.objects.values().get(
            pk=self.employee.pk,
        )

        self.assertEqual(
            self.client.get(self.url()).status_code,
            200,
        )

        response = self.change(
            [self.hr_group.pk, self.custom.pk],
            [self.viewer.pk],
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            self.memberships(),
            {self.base.pk, self.hr_group.pk, self.custom.pk},
        )

        response = self.change(
            [],
            [self.hr_group.pk, self.custom.pk],
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(self.memberships(), {self.base.pk})

        self.assertEqual(
            CustomUser.objects.values().get(
                pk=self.employee.pk,
            ),
            before,
        )


class EmployeeGroupConcurrencyTests(TransactionTestCase):
    def setUp(self):
        if connection.vendor != 'postgresql':
            self.skipTest('PostgreSQL row locks required.')

        self.admin = CustomUser.objects.create_superuser(
            username='concurrency-admin',
            password='Test-password!123',
        )

        self.employee = CustomUser.objects.create_user(
            username='concurrency-employee',
            password='Test-password!123',
        )

        self.employee.groups.add(Group.objects.get(name=EMPLOYEE_ROLE))

        self.group = Group.objects.create(name='Concurrent Finance')

        self.client.force_login(self.admin)

        self.second_client = Client()
        self.second_client.force_login(self.admin)

        self.employee_url = reverse(
            'employee-groups',
            kwargs={'pk': self.employee.pk},
        )

        self.members_url = reverse(
            'group-members',
            kwargs={'pk': self.group.pk},
        )

        self.member_url = reverse(
            'group-member-detail',
            kwargs={
                'pk': self.group.pk,
                'user_id': self.employee.pk,
            },
        )

    def change(self, client, add=(), remove=()):
        return client.patch(
            self.employee_url,
            {
                'add_group_ids': list(add),
                'remove_group_ids': list(remove),
            },
            content_type='application/json',
        )

    def assert_serialized(self, first, second):
        pids = Queue()

        def run_second():
            try:
                with connection.cursor() as cursor:
                    cursor.execute("SET lock_timeout = '10s'")
                    cursor.execute("SET statement_timeout = '15s'")
                    cursor.execute('SELECT pg_backend_pid()')
                    pids.put(cursor.fetchone()[0])

                return second().status_code
            finally:
                connections.close_all()

        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                self.assertIn(first().status_code, (200, 204))

                future = pool.submit(run_second)
                pid = pids.get(timeout=5)

                deadline = monotonic() + 5

                while monotonic() < deadline:
                    with connection.cursor() as cursor:
                        cursor.execute(
                            'SELECT pg_blocking_pids(%s)',
                            [pid],
                        )
                        blockers = cursor.fetchone()[0]

                    if blockers:
                        break

                    if future.done():
                        self.fail('Second request completed without waiting.')

                    sleep(0.02)
                else:
                    self.fail('Second request did not wait for a row lock.')

                self.assertFalse(future.done())

            self.assertIn(
                future.result(timeout=15),
                (200, 204),
            )

        self.assertFalse(self.employee.groups.filter(pk=self.group.pk).exists())

    def test_new_api_serializes_legacy_removal(self):
        self.assert_serialized(
            lambda: self.change(
                self.client,
                add=[self.group.pk],
            ),
            lambda: self.second_client.delete(
                self.member_url,
            ),
        )

    def test_legacy_api_serializes_new_removal(self):
        self.assert_serialized(
            lambda: self.client.post(
                self.members_url,
                {'user_id': self.employee.pk},
                content_type='application/json',
            ),
            lambda: self.change(
                self.second_client,
                remove=[self.group.pk],
            ),
        )
