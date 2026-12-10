from django.contrib.auth import get_user_model
from django.db import IntegrityError, connection, connections, transaction
from django.test import TransactionTestCase
from django.utils import timezone

from concurrent.futures import ThreadPoolExecutor
from datetime import date
from queue import Queue
from time import monotonic, sleep

from food.models import Food, FoodPrice, Menu, MenuCategory, PricingPeriod, Reservation, ReservationItem


class FinancialLockConcurrencyTests(TransactionTestCase):
    def setUp(self):
        self.actor = get_user_model().objects.create_user(
            username='financial-concurrency-admin',
            password='test-only-password',
            is_superuser=True,
            is_staff=True,
            must_change_password=False,
        )

        self.employee = get_user_model().objects.create_user(
            username='financial-concurrency-employee',
            password='test-only-password',
            must_change_password=False,
        )

        self.food = Food.objects.create(
            name='Financial concurrency food',
            price=150000,
            container_price=10000,
        )

        self.category = MenuCategory.objects.create(
            name='Financial concurrency category',
            slug='financial-concurrency-category',
        )

        self.menu = Menu.objects.create(
            date=date(2026, 12, 8),
            food=self.food,
            category=self.category,
        )

        self.period = PricingPeriod.objects.create(
            jalali_year=1405,
            jalali_month=9,
        )

        FoodPrice.objects.create(
            period=self.period,
            food=self.food,
            price=self.food.price,
            container_price=self.food.container_price,
        )

        self.period.is_locked = True
        self.period.locked_at = timezone.now()
        self.period.locked_by = self.actor

        self.period.save(
            update_fields=(
                'is_locked',
                'locked_at',
                'locked_by',
            ),
        )

    def configure_transaction(self):
        with connection.cursor() as cursor:
            cursor.execute("SET LOCAL lock_timeout = '10s'")
            cursor.execute("SET LOCAL statement_timeout = '15s'")

            cursor.execute('SHOW transaction_isolation')

            self.assertEqual(
                cursor.fetchone()[0],
                'read committed',
            )

            cursor.execute('SELECT pg_backend_pid()')

            return cursor.fetchone()[0]

    def create_reservation(self):
        reservation = Reservation.objects.create(
            user_id=self.employee.pk,
            menu_id=self.menu.pk,
        )

        ReservationItem.objects.create(
            reservation=reservation,
            food_price=160000,
        )

        return reservation.pk

    def unlock_period(self):
        return PricingPeriod.objects.filter(
            pk=self.period.pk,
        ).update(
            is_locked=False,
            locked_at=None,
            locked_by=None,
        )

    def delete_period(self):
        with connection.cursor() as cursor:
            cursor.execute(
                """
                DELETE FROM public.food_pricingperiod
                WHERE id = %s
                """,
                [self.period.pk],
            )

            return cursor.rowcount

    def worker(self, operation, ready):
        connections.close_all()

        try:
            with transaction.atomic():
                pid = self.configure_transaction()

                ready.put(pid)

                result = operation()

            return ('ok', result)

        except IntegrityError as exc:
            return (
                'integrity_error',
                exc.__cause__.sqlstate,
                str(exc),
            )

        finally:
            connections.close_all()

    def assert_blocked_by(self, worker_pid, blocker_pid, future):
        deadline = monotonic() + 5

        while monotonic() < deadline:
            if future.done():
                self.fail(f'Concurrent operation completed before blocking: {future.result()!r}')

            with connection.cursor() as cursor:
                cursor.execute(
                    'SELECT pg_blocking_pids(%s)',
                    [worker_pid],
                )

                blockers = cursor.fetchone()[0]

            if blocker_pid in blockers:
                return

            sleep(0.02)

        self.fail(f'Worker {worker_pid} did not block on transaction {blocker_pid}')

    def run_race(self, first, second, *, rollback_first=False):
        ready = Queue()

        with ThreadPoolExecutor(max_workers=1) as executor:
            with transaction.atomic():
                blocker_pid = self.configure_transaction()

                first_result = first()

                future = executor.submit(
                    self.worker,
                    second,
                    ready,
                )

                worker_pid = ready.get(timeout=5)

                self.assertNotEqual(
                    worker_pid,
                    blocker_pid,
                )

                self.assert_blocked_by(
                    worker_pid,
                    blocker_pid,
                    future,
                )

                if rollback_first:
                    transaction.set_rollback(True)

            second_result = future.result(timeout=20)

        return first_result, second_result

    def assert_history_rejection(self, result):
        self.assertEqual(
            result[:2],
            ('integrity_error', '23514'),
        )

        self.assertIn(
            'Pricing period has reservation history',
            result[2],
        )

    def test_reservation_commit_blocks_concurrent_unlock(self):
        _, result = self.run_race(
            self.create_reservation,
            self.unlock_period,
        )

        self.assert_history_rejection(result)

        self.period.refresh_from_db()

        self.assertTrue(self.period.is_locked)
        self.assertEqual(Reservation.objects.count(), 1)

    def test_reservation_rollback_allows_concurrent_unlock(self):
        _, result = self.run_race(
            self.create_reservation,
            self.unlock_period,
            rollback_first=True,
        )

        self.assertEqual(result, ('ok', 1))

        self.period.refresh_from_db()

        self.assertFalse(self.period.is_locked)
        self.assertIsNone(self.period.locked_at)
        self.assertIsNone(self.period.locked_by_id)
        self.assertFalse(Reservation.objects.exists())

    def test_reservation_waits_for_unlock_commit_and_is_rejected(self):
        updated, result = self.run_race(
            self.unlock_period,
            self.create_reservation,
        )

        self.assertEqual(updated, 1)

        self.assertEqual(
            result[:2],
            ('integrity_error', '23514'),
        )

        self.assertIn(
            'Reservation requires a locked pricing period',
            result[2],
        )

        self.period.refresh_from_db()

        self.assertFalse(self.period.is_locked)
        self.assertFalse(Reservation.objects.exists())

    def test_reservation_waits_for_unlock_rollback(self):
        _, result = self.run_race(
            self.unlock_period,
            self.create_reservation,
            rollback_first=True,
        )

        self.assertEqual(result[0], 'ok')

        self.period.refresh_from_db()

        self.assertTrue(self.period.is_locked)
        self.assertIsNotNone(self.period.locked_at)

        self.assertEqual(
            self.period.locked_by_id,
            self.actor.pk,
        )

        self.assertEqual(Reservation.objects.count(), 1)

    def test_reservation_waits_for_draft_delete_commit_and_is_rejected(self):
        self.assertEqual(self.unlock_period(), 1)

        FoodPrice.objects.filter(
            period=self.period,
        ).delete()

        deleted, result = self.run_race(
            self.delete_period,
            self.create_reservation,
        )

        self.assertEqual(deleted, 1)

        self.assertEqual(
            result[:2],
            ('integrity_error', '23514'),
        )

        self.assertIn(
            'Reservation requires a monthly pricing period',
            result[2],
        )

        self.assertFalse(
            PricingPeriod.objects.filter(
                pk=self.period.pk,
            ).exists()
        )

        self.assertFalse(Reservation.objects.exists())

    def test_reservation_waits_for_draft_delete_rollback_and_is_rejected(self):
        self.assertEqual(self.unlock_period(), 1)

        FoodPrice.objects.filter(
            period=self.period,
        ).delete()

        deleted, result = self.run_race(
            self.delete_period,
            self.create_reservation,
            rollback_first=True,
        )

        self.assertEqual(deleted, 1)

        self.assertEqual(
            result[:2],
            ('integrity_error', '23514'),
        )

        self.assertIn(
            'Reservation requires a locked pricing period',
            result[2],
        )

        self.period.refresh_from_db()

        self.assertFalse(self.period.is_locked)
        self.assertFalse(Reservation.objects.exists())
