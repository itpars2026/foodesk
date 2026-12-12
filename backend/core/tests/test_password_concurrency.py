from rest_framework.test import APIRequestFactory, force_authenticate

from django.contrib.auth.password_validation import validate_password
from django.db import (
    close_old_connections,
    connection,
    connections,
    transaction,
)
from django.test import TransactionTestCase
from django.urls import reverse

from concurrent.futures import ThreadPoolExecutor
from queue import Queue
from time import monotonic, sleep

from core.models import CustomUser
from core.services.employees import reset_employee_password
from core.views.auth import AuthViewSet


class PasswordConcurrencyTests(TransactionTestCase):
    ORIGINAL = 'Maple-River!82Quartz'
    TEMPORARY = 'Copper-Cloud!53Forest'
    PERSONAL = 'Silver-Lantern!49Ocean'
    SECOND = 'Amber-Mountain!68Falcon'

    def setUp(self):
        self.assertEqual(connection.vendor, 'postgresql')

        self.employee = CustomUser.objects.create_user(
            username='9876541',
            password=self.ORIGINAL,
            must_change_password=False,
        )

        for value in (
            self.ORIGINAL,
            self.TEMPORARY,
            self.PERSONAL,
            self.SECOND,
        ):
            validate_password(value, user=self.employee)

    def fresh_employee(self):
        return CustomUser.objects.get(
            pk=self.employee.pk,
        )

    @staticmethod
    def backend_pid():
        with connection.cursor() as cursor:
            cursor.execute('SELECT pg_backend_pid()')
            return cursor.fetchone()[0]

    def wait_until_blocked(self, worker_pid):
        blocker_pid = self.backend_pid()
        deadline = monotonic() + 10

        while monotonic() < deadline:
            with connection.cursor() as cursor:
                cursor.execute(
                    'SELECT pg_blocking_pids(%s)',
                    [worker_pid],
                )

                blockers = cursor.fetchone()[0]

            if blocker_pid in blockers:
                return

            sleep(0.02)

        self.fail(f'Worker {worker_pid} did not block on transaction {blocker_pid}.')

    @staticmethod
    def run_worker(ready, operation):
        close_old_connections()

        try:
            with connection.cursor() as cursor:
                cursor.execute("SET lock_timeout = '20s'")
                cursor.execute("SET statement_timeout = '30s'")
                cursor.execute('SELECT pg_backend_pid()')

                ready.put(cursor.fetchone()[0])

            return operation()

        finally:
            connections.close_all()

    def personal_change(self, user, new_value):
        request = APIRequestFactory().post(
            reverse('auth-change-password'),
            {
                'old_password': self.ORIGINAL,
                'new_password': new_value,
                'new_password_confirm': new_value,
            },
            format='json',
        )

        force_authenticate(
            request,
            user=user,
        )

        from django.contrib.sessions.middleware import SessionMiddleware

        middleware = SessionMiddleware(
            lambda request: None,
        )

        middleware.process_request(request)

        view = AuthViewSet.as_view(
            {'post': 'change_password'},
        )

        response = view(request)

        if response.status_code not in (200, 403):
            self.fail(f'Unexpected password change response: {response.status_code}, {response.data!r}')

        return response.status_code

    def execute_race(self, first_operation, second_operation):
        ready = Queue(maxsize=1)

        with ThreadPoolExecutor(max_workers=1) as executor:
            with transaction.atomic():
                CustomUser.objects.select_for_update().get(
                    pk=self.employee.pk,
                )

                future = executor.submit(
                    self.run_worker,
                    ready,
                    second_operation,
                )

                worker_pid = ready.get(timeout=10)

                self.wait_until_blocked(worker_pid)

                first_result = first_operation()

            second_result = future.result(timeout=35)

        return first_result, second_result

    def test_admin_reset_wins_over_stale_personal_change(self):
        stale = self.fresh_employee()

        def first_operation():
            reset_employee_password(
                self.fresh_employee(),
                new_password=self.TEMPORARY,
            )

        def second_operation():
            return self.personal_change(
                stale,
                self.PERSONAL,
            )

        _, status_code = self.execute_race(
            first_operation,
            second_operation,
        )

        self.assertEqual(status_code, 403)

        employee = self.fresh_employee()

        self.assertTrue(
            employee.check_password(self.TEMPORARY),
        )

        self.assertFalse(
            employee.check_password(self.PERSONAL),
        )

        self.assertTrue(employee.must_change_password)
        self.assertEqual(employee.auth_version, 1)

    def test_admin_reset_after_personal_change_wins(self):
        current = self.fresh_employee()

        def first_operation():
            return self.personal_change(
                current,
                self.PERSONAL,
            )

        def second_operation():
            reset_employee_password(
                self.fresh_employee(),
                new_password=self.TEMPORARY,
            )

            return True

        first_status, reset_completed = self.execute_race(
            first_operation,
            second_operation,
        )

        self.assertEqual(first_status, 200)
        self.assertTrue(reset_completed)

        employee = self.fresh_employee()

        self.assertTrue(
            employee.check_password(self.TEMPORARY),
        )

        self.assertFalse(
            employee.check_password(self.PERSONAL),
        )

        self.assertTrue(employee.must_change_password)
        self.assertEqual(employee.auth_version, 1)

    def test_deactivation_blocks_concurrent_personal_change(self):
        stale = self.fresh_employee()

        def first_operation():
            CustomUser.objects.filter(
                pk=self.employee.pk,
            ).update(is_active=False)

        def second_operation():
            return self.personal_change(
                stale,
                self.PERSONAL,
            )

        _, status_code = self.execute_race(
            first_operation,
            second_operation,
        )

        self.assertEqual(status_code, 403)

        employee = self.fresh_employee()

        self.assertFalse(employee.is_active)

        self.assertTrue(
            employee.check_password(self.ORIGINAL),
        )

        self.assertEqual(employee.auth_version, 1)

    def test_concurrent_personal_changes_only_one_succeeds(self):
        first_user = self.fresh_employee()
        second_user = self.fresh_employee()

        def first_operation():
            return self.personal_change(
                first_user,
                self.PERSONAL,
            )

        def second_operation():
            return self.personal_change(
                second_user,
                self.SECOND,
            )

        first_status, second_status = self.execute_race(
            first_operation,
            second_operation,
        )

        self.assertEqual(first_status, 200)
        self.assertEqual(second_status, 403)

        employee = self.fresh_employee()

        self.assertTrue(
            employee.check_password(self.PERSONAL),
        )

        self.assertFalse(
            employee.check_password(self.SECOND),
        )

        self.assertFalse(employee.must_change_password)
        self.assertEqual(employee.auth_version, 0)
