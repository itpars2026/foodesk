from rest_framework.exceptions import ValidationError

from django.db import (
    close_old_connections,
    connection,
    transaction,
)
from django.test import TransactionTestCase

from concurrent.futures import ThreadPoolExecutor
import logging
from queue import Queue
import time

from food.models import (
    Reservation,
    ReservationDrinkItem,
    ReservationItem,
    ReservationSideItem,
)
from food.services import create_reservations
from food.tests.reservations import test_batch_pricing_performance as fixtures


class BatchExistingConcurrencyTests(TransactionTestCase):
    def setUp(self):
        fixtures.BatchPricingPerformanceTests.setUpTestData.__func__(
            self,
        )

    rows = fixtures.BatchPricingPerformanceTests.rows

    def backend_pid(self):
        with connection.cursor() as cursor:
            cursor.execute('SELECT pg_backend_pid()')
            return cursor.fetchone()[0]

    def worker(self, rows, ready):
        close_old_connections()

        try:
            with connection.cursor() as cursor:
                cursor.execute("SET lock_timeout = '15s'")
                cursor.execute("SET statement_timeout = '25s'")
                cursor.execute('SELECT pg_backend_pid()')
                pid = cursor.fetchone()[0]

            ready.put(pid)

            try:
                result = create_reservations(
                    self.user,
                    rows,
                    cutoff_hour=10,
                )

                return (
                    'ok',
                    [reservation.pk for reservation in result],
                )

            except ValidationError as exc:
                return (
                    'validation_error',
                    exc.detail,
                    exc.get_codes(),
                )

        finally:
            connection.close()

    def wait_for_blocking(
        self,
        worker_pid,
        blocker_pid,
        future,
    ):
        deadline = time.monotonic() + 10

        while time.monotonic() < deadline:
            with connection.cursor() as cursor:
                cursor.execute(
                    'SELECT pg_blocking_pids(%s)',
                    [worker_pid],
                )

                blockers = cursor.fetchone()[0]

            if blocker_pid in blockers:
                self.assertFalse(future.done())
                return

            if future.done():
                self.fail(f'Worker completed before blocking: {future.result()!r}')

            time.sleep(0.05)

        self.fail('Overlapping batch did not wait for lock')

    def race(self, rollback_first):
        first_rows = self.rows(
            [self.menus[0], self.menus[1]],
            'multiselect',
        )

        second_rows = self.rows(
            [self.menus[2], self.menus[1]],
            'multiselect',
        )

        ready = Queue()

        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                blocker_pid = self.backend_pid()

                first = create_reservations(
                    self.user,
                    first_rows,
                    cutoff_hour=10,
                )

                first_ids = [reservation.pk for reservation in first]

                future = pool.submit(
                    self.worker,
                    second_rows,
                    ready,
                )

                worker_pid = ready.get(timeout=5)

                self.wait_for_blocking(
                    worker_pid,
                    blocker_pid,
                    future,
                )

                if rollback_first:
                    transaction.set_rollback(True)

            result = future.result(timeout=30)

        return first_ids, result

    def assert_financial_state(self, menus):
        reservations = Reservation.objects.filter(
            user=self.user,
        )

        self.assertEqual(reservations.count(), 2)

        self.assertEqual(
            set(reservations.values_list('menu_id', flat=True)),
            {menu.pk for menu in menus},
        )

        items = ReservationItem.objects.filter(
            reservation__user=self.user,
        )

        self.assertEqual(items.count(), 2)

        self.assertEqual(
            items.filter(
                is_current=True,
                is_sealed=True,
                is_cancelled=False,
            ).count(),
            2,
        )

        self.assertEqual(
            ReservationSideItem.objects.filter(
                reservation_item__reservation__user=self.user,
            ).count(),
            4,
        )

        self.assertEqual(
            ReservationDrinkItem.objects.filter(
                reservation_item__reservation__user=self.user,
            ).count(),
            4,
        )

        for reservation in reservations:
            self.assertEqual(
                reservation.total_price,
                301000,
            )

    def test_overlapping_batch_rejected_after_commit(self):
        first_ids, result = self.race(
            rollback_first=False,
        )

        self.assertEqual(
            result[0],
            'validation_error',
        )

        expected = f'برای منوی {self.menus[1].category.name} در تاریخ {self.menus[1].date} قبلاً رزرو ثبت شده است.'

        self.assertEqual(
            result[1],
            {'menu': expected},
        )

        self.assertEqual(
            result[2],
            {'menu': 'invalid'},
        )

        self.assertEqual(
            set(
                Reservation.objects.filter(
                    user=self.user,
                ).values_list('pk', flat=True)
            ),
            set(first_ids),
        )

        self.assert_financial_state(
            [self.menus[0], self.menus[1]],
        )

        logging.getLogger(__name__).info('OVERLAPPING_BATCH_COMMIT=VERIFIED')

    def test_overlapping_batch_succeeds_after_rollback(self):
        first_ids, result = self.race(
            rollback_first=True,
        )

        self.assertEqual(result[0], 'ok')
        self.assertEqual(len(result[1]), 2)

        self.assertFalse(
            Reservation.objects.filter(
                pk__in=first_ids,
            ).exists(),
        )

        self.assert_financial_state(
            [self.menus[2], self.menus[1]],
        )

        self.assertEqual(
            [Reservation.objects.get(pk=pk).menu_id for pk in result[1]],
            [
                self.menus[2].pk,
                self.menus[1].pk,
            ],
        )

        logging.getLogger(__name__).info('OVERLAPPING_BATCH_ROLLBACK=VERIFIED')
