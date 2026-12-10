from django.contrib.auth import get_user_model
from django.db import IntegrityError, connection, connections, transaction
from django.test import TransactionTestCase

from concurrent.futures import ThreadPoolExecutor
from datetime import date
from queue import Queue
from time import monotonic, sleep

from food.models import (
    Drink,
    Food,
    Menu,
    MenuCategory,
    Reservation,
    ReservationDrinkItem,
    ReservationItem,
    ReservationSideItem,
    Side,
)
from food.tests import prepare_monthly_prices


class FinancialSnapshotConcurrencyTests(TransactionTestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user(
            username='snapshot-concurrency-user',
            password='test-only-password',
            must_change_password=False,
        )

        self.other_user = get_user_model().objects.create_user(
            username='snapshot-concurrency-other',
            password='test-only-password',
            must_change_password=False,
        )

        self.food = Food.objects.create(
            name='Snapshot concurrency food',
            price=150000,
            container_price=10000,
        )

        self.side = Side.objects.create(
            name='Snapshot concurrency side',
            price=20000,
        )

        self.drink = Drink.objects.create(
            name='Snapshot concurrency drink',
            price=10000,
        )

        self.category = MenuCategory.objects.create(
            name='Snapshot concurrency category',
            slug='snapshot-concurrency-category',
        )

        self.menu = Menu.objects.create(
            date=date(2099, 1, 5),
            food=self.food,
            category=self.category,
        )

        prepare_monthly_prices(self.menu)
        with transaction.atomic():
            self.reservation = Reservation.objects.create(
                user=self.user,
                menu=self.menu,
            )

            self.item = ReservationItem.objects.create(
                reservation=self.reservation,
                food_price=160000,
                food_quantity=2,
            )

            self.other_reservation = Reservation.objects.create(
                user=self.other_user,
                menu=self.menu,
            )

            self.other_item = ReservationItem.objects.create(
                reservation=self.other_reservation,
                food_price=160000,
                food_quantity=2,
            )

    def configure_transaction(self):
        with connection.cursor() as cursor:
            cursor.execute("SET LOCAL lock_timeout = '10s'")
            cursor.execute("SET LOCAL statement_timeout = '15s'")

            cursor.execute('SHOW transaction_isolation')
            self.assertEqual(cursor.fetchone()[0], 'read committed')

            cursor.execute('SELECT pg_backend_pid()')
            return cursor.fetchone()[0]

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

    def run_blocking_race(
        self,
        first,
        second,
        *,
        rollback_first=False,
    ):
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

                self.assertNotEqual(worker_pid, blocker_pid)

                self.assert_blocked_by(
                    worker_pid,
                    blocker_pid,
                    future,
                )

                if rollback_first:
                    transaction.set_rollback(True)

            second_result = future.result(timeout=20)

        return first_result, second_result

    def lock_snapshot(self):
        return (
            ReservationItem.objects.select_for_update()
            .get(
                pk=self.item.pk,
            )
            .pk
        )

    def append_side(self, item_id):
        return ReservationSideItem.objects.create(
            reservation_item_id=item_id,
            side_id=self.side.pk,
            quantity=1,
            unit_price=20000,
        ).pk

    def append_drink(self, item_id):
        return ReservationDrinkItem.objects.create(
            reservation_item_id=item_id,
            drink_id=self.drink.pk,
            quantity=1,
            unit_price=10000,
        ).pk

    def assert_rejection(self, result, sqlstate, message):
        self.assertEqual(
            result[:2],
            ('integrity_error', sqlstate),
        )

        self.assertIn(message, result[2])

    def assert_original_snapshot_unchanged(self):
        self.item.refresh_from_db()

        self.assertTrue(self.item.is_sealed)
        self.assertEqual(self.item.food_price, 160000)
        self.assertEqual(self.item.food_quantity, 2)
        self.assertEqual(self.item.total_price, 320000)
        self.assertFalse(self.item.side_items.exists())
        self.assertFalse(self.item.drink_items.exists())

    def test_side_append_waits_for_parent_lock_and_is_rejected(self):
        _, result = self.run_blocking_race(
            self.lock_snapshot,
            lambda: self.append_side(self.item.pk),
        )

        self.assert_rejection(
            result,
            '23514',
            'Cannot append items to sealed reservation snapshot',
        )

        self.assert_original_snapshot_unchanged()

    def test_drink_append_waits_for_parent_rollback_and_is_rejected(self):
        _, result = self.run_blocking_race(
            self.lock_snapshot,
            lambda: self.append_drink(self.item.pk),
            rollback_first=True,
        )

        self.assert_rejection(
            result,
            '23514',
            'Cannot append items to sealed reservation snapshot',
        )

        self.assert_original_snapshot_unchanged()

    def run_invisible_parent_scenario(self, *, rollback):
        ready = Queue()

        with ThreadPoolExecutor(max_workers=1) as executor, transaction.atomic():
            blocker_pid = self.configure_transaction()

            self.other_reservation.items.filter(
                is_current=True,
            ).update(is_current=False)

            item = ReservationItem.objects.create(
                reservation=self.other_reservation,
                food_price=160000,
                food_quantity=2,
                is_sealed=False,
            )

            item_id = item.pk

            future = executor.submit(
                self.worker,
                lambda: self.append_side(item_id),
                ready,
            )

            worker_pid = ready.get(timeout=5)

            self.assertNotEqual(
                worker_pid,
                blocker_pid,
            )

            result = future.result(timeout=20)

            self.assert_rejection(
                result,
                '23503',
                'Reservation snapshot parent does not exist',
            )

            if rollback:
                transaction.set_rollback(True)

            else:
                self.append_drink(item_id)

                item.is_sealed = True
                item.save(update_fields=('is_sealed',))

        return item_id

    def test_uncommitted_snapshot_is_invisible_to_other_writer(self):
        item_id = self.run_invisible_parent_scenario(
            rollback=False,
        )

        item = ReservationItem.objects.get(pk=item_id)

        self.assertTrue(item.is_sealed)
        self.assertFalse(item.side_items.exists())
        self.assertEqual(item.drink_items.count(), 1)
        self.assertEqual(item.total_price, 330000)

    def test_rolled_back_open_snapshot_leaves_no_children(self):
        item_id = self.run_invisible_parent_scenario(
            rollback=True,
        )

        self.assertFalse(
            ReservationItem.objects.filter(pk=item_id).exists(),
        )

        self.assertFalse(
            ReservationSideItem.objects.filter(
                reservation_item_id=item_id,
            ).exists(),
        )

        self.assertFalse(
            ReservationDrinkItem.objects.filter(
                reservation_item_id=item_id,
            ).exists(),
        )

    def replace_original_snapshot(self, quantity):
        ReservationItem.objects.filter(
            pk=self.item.pk,
        ).update(is_current=False)

        return ReservationItem.objects.create(
            reservation_id=self.reservation.pk,
            food_price=160000,
            food_quantity=quantity,
            is_current=True,
        ).pk

    def test_competing_current_revision_is_rejected_after_commit(self):
        winner_id, result = self.run_blocking_race(
            lambda: self.replace_original_snapshot(3),
            lambda: self.replace_original_snapshot(4),
        )

        self.assert_rejection(
            result,
            '23505',
            'unique_current_reservation_item',
        )

        self.assert_original_snapshot_unchanged()
        self.assertFalse(self.item.is_current)

        self.assertEqual(
            self.reservation.items.count(),
            2,
        )

        current = self.reservation.current_item

        self.assertEqual(current.pk, winner_id)
        self.assertEqual(current.food_quantity, 3)
        self.assertEqual(current.total_price, 480000)
        self.assertTrue(current.is_sealed)

    def test_competing_current_revision_succeeds_after_rollback(self):
        rolled_back_id, result = self.run_blocking_race(
            lambda: self.replace_original_snapshot(3),
            lambda: self.replace_original_snapshot(4),
            rollback_first=True,
        )

        self.assertEqual(result[0], 'ok')

        self.assertFalse(
            ReservationItem.objects.filter(
                pk=rolled_back_id,
            ).exists(),
        )

        self.assert_original_snapshot_unchanged()
        self.assertFalse(self.item.is_current)

        self.assertEqual(
            self.reservation.items.count(),
            2,
        )

        current = self.reservation.current_item

        self.assertEqual(current.pk, result[1])
        self.assertEqual(current.food_quantity, 4)
        self.assertEqual(current.total_price, 640000)
        self.assertTrue(current.is_sealed)
