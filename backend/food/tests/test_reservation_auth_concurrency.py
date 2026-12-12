from rest_framework.test import APIRequestFactory, force_authenticate

from django.contrib.auth.models import Group
from django.db import (
    close_old_connections,
    connection,
    connections,
    transaction,
)
from django.test import TransactionTestCase
from django.urls import reverse
from django.utils import timezone

from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime
from queue import Queue
from time import monotonic, sleep
from unittest.mock import patch

from core.models import Building, CustomUser
from core.roles import EMPLOYEE_ROLE, VIEWER_ROLE
from core.services.employees import reset_employee_password
from food.models import Food, Menu, MenuCategory, Reservation, ReservationItem
from food.tests import prepare_monthly_prices
from food.views.reservations import ReservationViewSet


class ReservationAuthorizationConcurrencyTests(TransactionTestCase):
    ORIGINAL = 'Maple-River!82Quartz'
    TEMPORARY = 'Copper-Cloud!53Forest'
    PERSONAL = 'Silver-Lantern!49Ocean'

    def setUp(self):
        self.assertEqual(connection.vendor, 'postgresql')

        self.employee = CustomUser.objects.create_user(
            username='9876541',
            password=self.ORIGINAL,
            must_change_password=False,
        )

        self.employee_group = Group.objects.get(
            name=EMPLOYEE_ROLE,
        )

        self.viewer_group = Group.objects.get(
            name=VIEWER_ROLE,
        )

        self.employee.groups.add(self.employee_group)

        self.building = Building.objects.create(
            number='2101',
            is_active=True,
        )

        self.food = Food.objects.create(
            name='Authorization concurrency food',
            price=100000,
            container_price=10000,
        )

        self.category = MenuCategory.objects.create(
            name='Authorization concurrency category',
            slug='authorization-concurrency',
        )

        self.menu = Menu.objects.create(
            date=date(2099, 1, 5),
            food=self.food,
            category=self.category,
        )

        prepare_monthly_prices(self.menu)

        now = timezone.make_aware(
            datetime(2099, 1, 1, 8),
            timezone.get_default_timezone(),
        )

        clock = patch(
            'food.services.deadlines._local_now',
            return_value=now,
        )

        clock.start()
        self.addCleanup(clock.stop)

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

    def race(self, first, second, *, rollback_first=False):
        ready = Queue(maxsize=1)

        with ThreadPoolExecutor(max_workers=1) as executor:
            with transaction.atomic():
                first_result = first()

                future = executor.submit(
                    self.run_worker,
                    ready,
                    second,
                )

                worker_pid = ready.get(timeout=10)

                self.assertNotEqual(
                    worker_pid,
                    self.backend_pid(),
                )

                self.wait_until_blocked(worker_pid)
                self.assertFalse(future.done())

                if rollback_first:
                    transaction.set_rollback(True)

            second_result = future.result(timeout=35)

        return first_result, second_result

    def request_create(self, user):
        request = APIRequestFactory().post(
            reverse('reservation-list'),
            {
                'reservations': [
                    {
                        'menu': self.menu.pk,
                        'building': self.building.pk,
                    },
                ],
            },
            format='json',
        )

        force_authenticate(request, user=user)

        response = ReservationViewSet.as_view(
            {'post': 'create'},
        )(request)

        return response.status_code, response.data

    def request_update(self, user, reservation_id):
        request = APIRequestFactory().patch(
            reverse(
                'reservation-detail',
                kwargs={'pk': reservation_id},
            ),
            {'food_quantity': 2},
            format='json',
        )

        force_authenticate(request, user=user)

        response = ReservationViewSet.as_view(
            {'patch': 'partial_update'},
        )(request, pk=reservation_id)

        return response.status_code, response.data

    def request_cancel(self, user, reservation_id):
        request = APIRequestFactory().post(
            reverse(
                'reservation-cancel',
                kwargs={'pk': reservation_id},
            ),
            {},
            format='json',
        )

        force_authenticate(request, user=user)

        response = ReservationViewSet.as_view(
            {'post': 'cancel'},
        )(request, pk=reservation_id)

        return response.status_code, response.data

    def deactivate(self):
        return CustomUser.objects.filter(
            pk=self.employee.pk,
        ).update(is_active=False)

    def deactivate_and_reactivate(self):
        self.deactivate()

        return CustomUser.objects.filter(
            pk=self.employee.pk,
        ).update(is_active=True)

    def admin_reset(self):
        return reset_employee_password(
            self.fresh_employee(),
            new_password=self.TEMPORARY,
        )

    def personal_password_change(self):
        user = self.fresh_employee()

        user.set_password(self.PERSONAL)

        user.save(update_fields=['password'])

    def make_viewer_only(self):
        user = CustomUser.objects.select_for_update(
            no_key=True,
        ).get(pk=self.employee.pk)

        user.groups.set([self.viewer_group])

    def reserve(self):
        status, data = self.request_create(
            self.fresh_employee(),
        )

        self.assertEqual(status, 201, data)

        return Reservation.objects.get(
            pk=data[0]['id'],
        )

    def financial_state(self, reservation):
        reservation.refresh_from_db()

        return {
            'status': reservation.status,
            'total': reservation.total_price,
            'revisions': list(
                reservation.items.order_by('pk').values(),
            ),
        }

    def assert_no_reservation(self):
        self.assertFalse(
            Reservation.objects.filter(
                user_id=self.employee.pk,
            ).exists(),
        )

        self.assertFalse(
            ReservationItem.objects.filter(
                reservation__user_id=self.employee.pk,
            ).exists(),
        )

    def assert_denied(self, result):
        status, data = result
        self.assertEqual(status, 403, data)

    def test_deactivation_blocks_concurrent_create(self):
        stale = self.fresh_employee()

        _, result = self.race(
            self.deactivate,
            lambda: self.request_create(stale),
        )

        self.assert_denied(result)
        self.assert_no_reservation()
        self.assertFalse(self.fresh_employee().is_active)
        self.assertEqual(self.fresh_employee().auth_version, 1)

    def test_deactivation_blocks_concurrent_update(self):
        reservation = self.reserve()
        before = self.financial_state(reservation)
        stale = self.fresh_employee()

        _, result = self.race(
            self.deactivate,
            lambda: self.request_update(
                stale,
                reservation.pk,
            ),
        )

        self.assert_denied(result)
        self.assertEqual(
            self.financial_state(reservation),
            before,
        )

    def test_deactivation_blocks_concurrent_cancel(self):
        reservation = self.reserve()
        before = self.financial_state(reservation)
        stale = self.fresh_employee()

        _, result = self.race(
            self.deactivate,
            lambda: self.request_cancel(
                stale,
                reservation.pk,
            ),
        )

        self.assert_denied(result)
        self.assertEqual(
            self.financial_state(reservation),
            before,
        )

    def test_create_commit_precedes_deactivation(self):
        current = self.fresh_employee()

        result, affected = self.race(
            lambda: self.request_create(current),
            self.deactivate,
        )

        status, data = result

        self.assertEqual(status, 201, data)
        self.assertEqual(affected, 1)

        reservation = Reservation.objects.get(
            pk=data[0]['id'],
        )

        self.assertEqual(
            reservation.status,
            Reservation.Status.RESERVED,
        )

        self.assertEqual(reservation.total_price, 110000)
        self.assertEqual(reservation.items.count(), 1)
        self.assertTrue(reservation.current_item.is_sealed)
        self.assertFalse(self.fresh_employee().is_active)

    def test_update_commit_precedes_deactivation(self):
        reservation = self.reserve()
        current = self.fresh_employee()

        result, affected = self.race(
            lambda: self.request_update(
                current,
                reservation.pk,
            ),
            self.deactivate,
        )

        status, data = result

        self.assertEqual(status, 200, data)
        self.assertEqual(affected, 1)

        reservation.refresh_from_db()

        self.assertEqual(reservation.items.count(), 2)
        self.assertEqual(
            reservation.current_item.food_quantity,
            2,
        )
        self.assertEqual(reservation.total_price, 220000)
        self.assertFalse(self.fresh_employee().is_active)

    def test_cancel_commit_precedes_deactivation(self):
        reservation = self.reserve()
        current = self.fresh_employee()

        result, affected = self.race(
            lambda: self.request_cancel(
                current,
                reservation.pk,
            ),
            self.deactivate,
        )

        status, data = result

        self.assertEqual(status, 200, data)
        self.assertEqual(affected, 1)

        reservation.refresh_from_db()

        self.assertEqual(
            reservation.status,
            Reservation.Status.CANCELLED,
        )

        self.assertEqual(reservation.total_price, 0)
        self.assertEqual(reservation.items.count(), 2)
        self.assertTrue(
            reservation.current_item.is_cancelled,
        )
        self.assertFalse(self.fresh_employee().is_active)

    def test_admin_password_reset_blocks_stale_create(self):
        stale = self.fresh_employee()

        _, result = self.race(
            self.admin_reset,
            lambda: self.request_create(stale),
        )

        self.assert_denied(result)
        self.assert_no_reservation()

        user = self.fresh_employee()

        self.assertTrue(user.must_change_password)
        self.assertEqual(user.auth_version, 1)

    def test_personal_password_change_blocks_stale_create(self):
        stale = self.fresh_employee()

        _, result = self.race(
            self.personal_password_change,
            lambda: self.request_create(stale),
        )

        self.assert_denied(result)
        self.assert_no_reservation()

        self.assertTrue(
            self.fresh_employee().check_password(
                self.PERSONAL,
            ),
        )

    def test_reactivation_does_not_restore_stale_authorization(self):
        stale = self.fresh_employee()

        _, result = self.race(
            self.deactivate_and_reactivate,
            lambda: self.request_create(stale),
        )

        self.assert_denied(result)
        self.assert_no_reservation()

        self.assertTrue(self.fresh_employee().is_active)
        self.assertEqual(self.fresh_employee().auth_version, 1)

    def test_deactivation_rollback_allows_create(self):
        stale = self.fresh_employee()

        _, result = self.race(
            self.deactivate,
            lambda: self.request_create(stale),
            rollback_first=True,
        )

        status, data = result

        self.assertEqual(status, 201, data)
        self.assertTrue(self.fresh_employee().is_active)
        self.assertEqual(self.fresh_employee().auth_version, 0)

        self.assertEqual(
            Reservation.objects.filter(
                user_id=self.employee.pk,
            ).count(),
            1,
        )

    def test_locked_viewer_role_change_blocks_stale_create(self):
        stale = self.fresh_employee()

        _, result = self.race(
            self.make_viewer_only,
            lambda: self.request_create(stale),
        )

        self.assert_denied(result)
        self.assert_no_reservation()

        self.assertEqual(
            set(
                self.fresh_employee().groups.values_list(
                    'name',
                    flat=True,
                ),
            ),
            {VIEWER_ROLE},
        )
