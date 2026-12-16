from django.contrib.auth import get_user_model
from django.db import IntegrityError, connection, connections, transaction
from django.test import TransactionTestCase

from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from queue import Queue
from time import monotonic, sleep

from common.jalali import parse_jalali_date
from food.models import Food, Menu, MenuCategory, MenuStatus, Reservation, ReservationItem
from food.tests import prepare_monthly_prices


class FinancialIdentityConcurrencyTests(TransactionTestCase):
    def setUp(self):
        self.employee = get_user_model().objects.create_user(
            username='identity-concurrency-employee',
            password='test-password',
            must_change_password=False,
        )

        self.food = Food.objects.create(
            name='Identity concurrency food',
            price=150000,
            container_price=10000,
        )

        self.other_food = Food.objects.create(
            name='Identity concurrency other food',
            price=200000,
            container_price=12000,
        )

        self.category = MenuCategory.objects.create(
            name='Identity concurrency category',
            slug='identity-concurrency-category',
        )

        self.other_category = MenuCategory.objects.create(
            name='Identity concurrency other category',
            slug='identity-concurrency-other-category',
        )

        self.original_date = parse_jalali_date('1405/09/20')
        self.new_date = self.original_date + timedelta(days=1)

        self.menu = Menu.objects.create(
            date=self.original_date,
            food=self.food,
            category=self.category,
        )

        prepare_monthly_prices(self.menu)
        with connection.cursor() as cursor:
            cursor.execute('SHOW transaction_isolation')
            self.assertEqual(cursor.fetchone()[0], 'read committed')

    @staticmethod
    def backend_pid():
        with connection.cursor() as cursor:
            cursor.execute('SELECT pg_backend_pid()')
            return cursor.fetchone()[0]

    def wait_for_blocking(self, worker_pid, blocker_pid, future):
        self.assertNotEqual(worker_pid, blocker_pid)

        deadline = monotonic() + 5

        while monotonic() < deadline:
            if future.done():
                future.result()
                self.fail('Worker completed before the expected PostgreSQL blocking.')

            with connection.cursor() as cursor:
                cursor.execute(
                    'SELECT pg_blocking_pids(%s)',
                    [worker_pid],
                )
                blockers = cursor.fetchone()[0]

            if blocker_pid in blockers:
                self.assertFalse(future.done())
                return

            sleep(0.02)

        self.fail('Expected PostgreSQL transaction blocking was not observed.')

    @staticmethod
    def worker(operation, ready):
        try:
            with transaction.atomic():
                with connection.cursor() as cursor:
                    cursor.execute("SET LOCAL lock_timeout = '10s'")
                    cursor.execute("SET LOCAL statement_timeout = '15s'")
                    cursor.execute('SHOW transaction_isolation')

                    if cursor.fetchone()[0] != 'read committed':
                        raise AssertionError('Unexpected worker isolation level')

                    cursor.execute('SELECT pg_backend_pid()')
                    ready.put(cursor.fetchone()[0])

                return operation()
        finally:
            connections.close_all()

    def insert_reservation(self):
        reservation = Reservation.objects.create(
            user_id=self.employee.pk,
            menu_id=self.menu.pk,
        )
        ReservationItem.objects.create(
            reservation=reservation,
            food_price=160000,
        )

        return reservation.pk

    def update_menu(self, **fields):
        return Menu.objects.filter(pk=self.menu.pk).update(**fields)

    def assert_menu_identity(
        self,
        *,
        expected_date=None,
        expected_food_id=None,
        expected_category_id=None,
    ):
        menu = Menu.objects.get(pk=self.menu.pk)

        self.assertEqual(
            menu.date,
            self.original_date if expected_date is None else expected_date,
        )

        self.assertEqual(
            menu.food_id,
            self.food.pk if expected_food_id is None else expected_food_id,
        )

        self.assertEqual(
            menu.category_id,
            self.category.pk if expected_category_id is None else expected_category_id,
        )

        self.assertEqual(menu.status, MenuStatus.AVAILABLE)

    def assert_single_reservation(self, reservation_id):
        reservations = Reservation.objects.filter(
            menu_id=self.menu.pk,
        )

        self.assertEqual(reservations.count(), 1)

        reservation = reservations.get()

        self.assertEqual(reservation.pk, reservation_id)
        self.assertEqual(reservation.user_id, self.employee.pk)
        self.assertEqual(reservation.menu_id, self.menu.pk)
        self.assertEqual(
            reservation.status,
            Reservation.Status.RESERVED,
        )

    def assert_reservation_blocks_identity_update(self, **fields):
        ready = Queue()

        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                blocker_pid = self.backend_pid()

                reservation_id = self.insert_reservation()

                future = pool.submit(
                    self.worker,
                    lambda: self.update_menu(**fields),
                    ready,
                )

                worker_pid = ready.get(timeout=5)

                self.wait_for_blocking(
                    worker_pid,
                    blocker_pid,
                    future,
                )

            with self.assertRaises(IntegrityError) as caught:
                future.result(timeout=20)

        self.assertEqual(
            caught.exception.__cause__.sqlstate,
            '23514',
        )

        self.assert_menu_identity()
        self.assert_single_reservation(reservation_id)

    def test_reservation_blocks_concurrent_menu_date_update(self):
        self.assert_reservation_blocks_identity_update(
            date=self.new_date,
        )

    def test_reservation_blocks_concurrent_menu_food_update(self):
        self.assert_reservation_blocks_identity_update(
            food_id=self.other_food.pk,
        )

    def test_reservation_blocks_concurrent_menu_category_update(self):
        self.assert_reservation_blocks_identity_update(
            category_id=self.other_category.pk,
        )

    def test_reservation_waits_for_menu_date_update_commit(self):
        ready = Queue()

        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                blocker_pid = self.backend_pid()

                self.assertEqual(
                    self.update_menu(date=self.new_date),
                    1,
                )

                future = pool.submit(
                    self.worker,
                    self.insert_reservation,
                    ready,
                )

                worker_pid = ready.get(timeout=5)

                self.wait_for_blocking(
                    worker_pid,
                    blocker_pid,
                    future,
                )

            reservation_id = future.result(timeout=20)

        self.assert_menu_identity(
            expected_date=self.new_date,
        )

        self.assert_single_reservation(reservation_id)

    def test_menu_update_succeeds_after_reservation_rollback(self):
        ready = Queue()

        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                blocker_pid = self.backend_pid()

                reservation_id = self.insert_reservation()

                future = pool.submit(
                    self.worker,
                    lambda: self.update_menu(date=self.new_date),
                    ready,
                )

                worker_pid = ready.get(timeout=5)

                self.wait_for_blocking(
                    worker_pid,
                    blocker_pid,
                    future,
                )

                transaction.set_rollback(True)

            self.assertEqual(future.result(timeout=20), 1)

        self.assertFalse(
            Reservation.objects.filter(pk=reservation_id).exists(),
        )

        self.assertFalse(
            Reservation.objects.filter(
                menu_id=self.menu.pk,
            ).exists(),
        )

        self.assert_menu_identity(
            expected_date=self.new_date,
        )

    def test_reservation_succeeds_after_menu_update_rollback(self):
        ready = Queue()

        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                blocker_pid = self.backend_pid()

                self.assertEqual(
                    self.update_menu(date=self.new_date),
                    1,
                )

                future = pool.submit(
                    self.worker,
                    self.insert_reservation,
                    ready,
                )

                worker_pid = ready.get(timeout=5)

                self.wait_for_blocking(
                    worker_pid,
                    blocker_pid,
                    future,
                )

                transaction.set_rollback(True)

            reservation_id = future.result(timeout=20)

        self.assert_menu_identity()
        self.assert_single_reservation(reservation_id)
