from django.contrib.auth import get_user_model
from django.db import IntegrityError, connection, transaction
from django.test import TransactionTestCase

from datetime import date, timedelta

from core.models import Building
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


class FinancialSnapshotGuardTests(TransactionTestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user(
            username='snapshot-employee',
            password='test-only-password',
            must_change_password=False,
        )

        self.other_user = get_user_model().objects.create_user(
            username='snapshot-other-employee',
            password='test-only-password',
            must_change_password=False,
        )

        self.building = Building.objects.create(
            number='2101',
            is_active=True,
        )

        self.other_building = Building.objects.create(
            number='2102',
            is_active=True,
        )

        self.food = Food.objects.create(
            name='Snapshot food',
            price=150000,
            container_price=10000,
        )

        self.side = Side.objects.create(
            name='Snapshot side',
            price=20000,
        )

        self.other_side = Side.objects.create(
            name='Other snapshot side',
            price=30000,
        )

        self.drink = Drink.objects.create(
            name='Snapshot drink',
            price=10000,
        )

        self.other_drink = Drink.objects.create(
            name='Other snapshot drink',
            price=15000,
        )

        self.category = MenuCategory.objects.create(
            name='Snapshot category',
            slug='snapshot-category',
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

            self.item = self.create_sealed_snapshot(
                self.reservation,
            )

            self.other_reservation = Reservation.objects.create(
                user=self.other_user,
                menu=self.menu,
            )

            self.other_item = self.create_sealed_snapshot(
                self.other_reservation,
            )

        self.side_item = self.item.side_items.get()
        self.drink_item = self.item.drink_items.get()

    def create_open_snapshot(self, reservation, **overrides):
        values = {
            'reservation': reservation,
            'building': self.building,
            'building_number_snapshot': self.building.number,
            'food_price': 160000,
            'food_quantity': 2,
            'side': self.side,
            'side_price': 20000,
            'side_quantity': 2,
            'drink': self.drink,
            'drink_price': 10000,
            'drink_quantity': 3,
            'is_current': True,
            'is_cancelled': False,
            'is_sealed': False,
        }

        values.update(overrides)

        return ReservationItem.objects.create(**values)

    def append_children(self, item):
        ReservationSideItem.objects.create(
            reservation_item=item,
            side=self.side,
            quantity=2,
            unit_price=20000,
        )

        ReservationDrinkItem.objects.create(
            reservation_item=item,
            drink=self.drink,
            quantity=3,
            unit_price=10000,
        )

    def seal(self, item):
        item.is_sealed = True
        item.save(update_fields=('is_sealed',))

    def create_sealed_snapshot(self, reservation, **overrides):
        with transaction.atomic():
            item = self.create_open_snapshot(
                reservation,
                **overrides,
            )
            self.append_children(item)
            self.seal(item)

        return item

    def assert_rejected(self, operation, message):
        with self.assertRaises(IntegrityError) as caught, transaction.atomic():
            operation()

        self.assertEqual(
            caught.exception.__cause__.sqlstate,
            '23514',
        )

        self.assertIn(
            message,
            str(caught.exception),
        )

    def assert_snapshot_unchanged(self):
        self.item.refresh_from_db()

        self.assertEqual(self.item.food_price, 160000)
        self.assertEqual(self.item.food_quantity, 2)
        self.assertEqual(self.item.side_price, 20000)
        self.assertEqual(self.item.side_quantity, 2)
        self.assertEqual(self.item.drink_price, 10000)
        self.assertEqual(self.item.drink_quantity, 3)

        self.assertEqual(
            self.item.reservation_id,
            self.reservation.pk,
        )

        self.assertEqual(
            self.item.building_id,
            self.building.pk,
        )

        self.assertEqual(
            self.item.building_number_snapshot,
            '2101',
        )

        self.assertTrue(self.item.is_sealed)

        self.assertEqual(self.item.side_items.count(), 1)
        self.assertEqual(self.item.drink_items.count(), 1)

        self.assertEqual(self.item.total_price, 390000)

    # --------------------------------------------------
    # Parent snapshot immutability: 8 tests.
    # --------------------------------------------------

    def test_food_price_cannot_be_changed(self):
        self.assert_rejected(
            lambda: ReservationItem.objects.filter(
                pk=self.item.pk,
            ).update(food_price=1),
            'Reservation snapshot financial data is immutable',
        )

        self.assert_snapshot_unchanged()

    def test_legacy_side_and_drink_prices_cannot_be_changed(self):
        for field in ('side_price', 'drink_price'):
            with self.subTest(field=field):
                self.assert_rejected(
                    lambda field=field: ReservationItem.objects.filter(
                        pk=self.item.pk,
                    ).update(**{field: 1}),
                    'Reservation snapshot financial data is immutable',
                )

        self.assert_snapshot_unchanged()

    def test_parent_quantities_cannot_be_changed(self):
        for field in (
            'food_quantity',
            'side_quantity',
            'drink_quantity',
        ):
            with self.subTest(field=field):
                self.assert_rejected(
                    lambda field=field: ReservationItem.objects.filter(
                        pk=self.item.pk,
                    ).update(**{field: 9}),
                    'Reservation snapshot financial data is immutable',
                )

        self.assert_snapshot_unchanged()

    def test_snapshot_identity_cannot_be_changed(self):
        self.assert_rejected(
            lambda: ReservationItem.objects.filter(
                pk=self.item.pk,
            ).update(
                reservation_id=self.other_reservation.pk,
            ),
            'Reservation snapshot financial data is immutable',
        )

        self.assert_snapshot_unchanged()

    def test_building_snapshot_cannot_be_changed(self):
        for values in (
            {'building_id': self.other_building.pk},
            {'building_number_snapshot': '99999'},
            {
                'building_id': None,
                'building_number_snapshot': None,
            },
        ):
            with self.subTest(values=values):
                self.assert_rejected(
                    lambda values=values: ReservationItem.objects.filter(
                        pk=self.item.pk,
                    ).update(**values),
                    'Reservation snapshot financial data is immutable',
                )

        self.assert_snapshot_unchanged()

    def test_cancellation_flag_cannot_be_rewritten(self):
        self.assert_rejected(
            lambda: ReservationItem.objects.filter(
                pk=self.item.pk,
            ).update(is_cancelled=True),
            'Reservation snapshot financial data is immutable',
        )

        self.item.refresh_from_db()

        self.assertFalse(self.item.is_cancelled)
        self.assert_snapshot_unchanged()

    def test_direct_sql_price_mutation_is_rejected(self):
        def operation():
            with connection.cursor() as cursor:
                cursor.execute(
                    """
                    UPDATE public.food_reservationitem
                    SET food_price = 1
                    WHERE id = %s
                    """,
                    [self.item.pk],
                )

        self.assert_rejected(
            operation,
            'Reservation snapshot financial data is immutable',
        )

        self.assert_snapshot_unchanged()

    def test_parent_physical_delete_is_rejected(self):
        def operation():
            with connection.cursor() as cursor:
                cursor.execute(
                    """
                    DELETE FROM public.food_reservationitem
                    WHERE id = %s
                    """,
                    [self.item.pk],
                )

        self.assert_rejected(
            operation,
            'Reservation snapshot cannot be physically deleted',
        )

        self.assert_snapshot_unchanged()

    # --------------------------------------------------
    # Child snapshot protection: 8 tests.
    # --------------------------------------------------

    def test_side_price_update_is_rejected(self):
        self.assert_rejected(
            lambda: ReservationSideItem.objects.filter(
                pk=self.side_item.pk,
            ).update(unit_price=1),
            'Reservation snapshot child data is immutable',
        )

        self.side_item.refresh_from_db()
        self.assertEqual(self.side_item.unit_price, 20000)

    def test_side_quantity_update_is_rejected(self):
        self.assert_rejected(
            lambda: ReservationSideItem.objects.filter(
                pk=self.side_item.pk,
            ).update(quantity=9),
            'Reservation snapshot child data is immutable',
        )

        self.side_item.refresh_from_db()
        self.assertEqual(self.side_item.quantity, 2)

    def test_drink_price_update_is_rejected(self):
        self.assert_rejected(
            lambda: ReservationDrinkItem.objects.filter(
                pk=self.drink_item.pk,
            ).update(unit_price=1),
            'Reservation snapshot child data is immutable',
        )

        self.drink_item.refresh_from_db()
        self.assertEqual(self.drink_item.unit_price, 10000)

    def test_drink_quantity_update_is_rejected(self):
        self.assert_rejected(
            lambda: ReservationDrinkItem.objects.filter(
                pk=self.drink_item.pk,
            ).update(quantity=9),
            'Reservation snapshot child data is immutable',
        )

        self.drink_item.refresh_from_db()
        self.assertEqual(self.drink_item.quantity, 3)

    def test_side_physical_delete_is_rejected(self):
        self.assert_rejected(
            lambda: ReservationSideItem.objects.filter(
                pk=self.side_item.pk,
            ).delete(),
            'Reservation snapshot child data is immutable',
        )

        self.assertEqual(self.item.side_items.count(), 1)

    def test_drink_physical_delete_is_rejected(self):
        self.assert_rejected(
            lambda: ReservationDrinkItem.objects.filter(
                pk=self.drink_item.pk,
            ).delete(),
            'Reservation snapshot child data is immutable',
        )

        self.assertEqual(self.item.drink_items.count(), 1)

    def test_append_side_to_sealed_snapshot_is_rejected(self):
        self.assert_rejected(
            lambda: ReservationSideItem.objects.create(
                reservation_item=self.item,
                side=self.other_side,
                quantity=1,
                unit_price=30000,
            ),
            'Cannot append items to sealed reservation snapshot',
        )

        self.assert_snapshot_unchanged()

    def test_append_drink_to_sealed_snapshot_is_rejected(self):
        self.assert_rejected(
            lambda: ReservationDrinkItem.objects.create(
                reservation_item=self.item,
                drink=self.other_drink,
                quantity=1,
                unit_price=15000,
            ),
            'Cannot append items to sealed reservation snapshot',
        )

        self.assert_snapshot_unchanged()

    # --------------------------------------------------
    # Snapshot lifecycle: 6 tests.
    # --------------------------------------------------

    def test_sealed_snapshot_cannot_be_reopened(self):
        self.assert_rejected(
            lambda: ReservationItem.objects.filter(
                pk=self.item.pk,
            ).update(is_sealed=False),
            'Sealed reservation snapshot cannot be reopened',
        )

        self.assert_snapshot_unchanged()

    def test_historical_snapshot_cannot_be_reactivated(self):
        with transaction.atomic():
            ReservationItem.objects.filter(
                pk=self.item.pk,
            ).update(is_current=False)

            self.create_sealed_snapshot(
                self.reservation,
            )

        self.assert_rejected(
            lambda: ReservationItem.objects.filter(
                pk=self.item.pk,
            ).update(is_current=True),
            'Historical reservation snapshot cannot be reactivated',
        )

        self.item.refresh_from_db()

        self.assertFalse(self.item.is_current)
        self.assertTrue(self.item.is_sealed)

    def test_current_snapshot_can_be_retired_and_replaced(self):
        with transaction.atomic():
            ReservationItem.objects.filter(
                pk=self.item.pk,
            ).update(is_current=False)

            replacement = self.create_sealed_snapshot(
                self.reservation,
                food_quantity=3,
            )

        self.item.refresh_from_db()
        replacement.refresh_from_db()

        self.assertFalse(self.item.is_current)
        self.assertTrue(self.item.is_sealed)

        self.assertTrue(replacement.is_current)
        self.assertTrue(replacement.is_sealed)

        self.assertEqual(self.item.total_price, 390000)
        self.assertEqual(replacement.total_price, 550000)

        self.assertEqual(
            self.reservation.items.count(),
            2,
        )

        self.assertEqual(
            self.reservation.current_item.pk,
            replacement.pk,
        )

    def test_snapshot_timestamp_cannot_be_rewritten_alone(self):
        self.assert_rejected(
            lambda: ReservationItem.objects.filter(
                pk=self.item.pk,
            ).update(
                datetime_modified=(self.item.datetime_modified + timedelta(days=1)),
            ),
            'Reservation snapshot timestamp cannot be rewritten',
        )

    def test_snapshot_timestamp_cannot_move_backwards(self):
        self.assert_rejected(
            lambda: ReservationItem.objects.filter(
                pk=self.item.pk,
            ).update(
                is_current=False,
                datetime_modified=(self.item.datetime_modified - timedelta(days=1)),
            ),
            'Reservation snapshot timestamp cannot move backwards',
        )

        self.item.refresh_from_db()
        self.assertTrue(self.item.is_current)

    def test_open_snapshot_financial_fields_are_immutable(self):
        with transaction.atomic():
            self.other_reservation.items.filter(
                is_current=True,
            ).update(is_current=False)

            item = self.create_open_snapshot(
                self.other_reservation,
            )

            self.assert_rejected(
                lambda: ReservationItem.objects.filter(
                    pk=item.pk,
                ).update(food_price=1),
                'Reservation snapshot financial data is immutable',
            )

            self.append_children(item)
            self.seal(item)

        item.refresh_from_db()

        self.assertTrue(item.is_sealed)
        self.assertEqual(item.total_price, 390000)

    # --------------------------------------------------
    # Real commit / rollback / deferred constraint: 4 tests.
    # --------------------------------------------------

    def test_unsealed_snapshot_commit_is_rejected(self):
        body_completed = False

        def operation():
            nonlocal body_completed

            self.other_reservation.items.filter(
                is_current=True,
            ).update(is_current=False)

            item = self.create_open_snapshot(
                self.other_reservation,
            )

            self.append_children(item)

            body_completed = True

        self.assert_rejected(
            operation,
            'Reservation snapshot must be sealed before commit',
        )

        self.assertTrue(body_completed)

        self.assertEqual(
            self.other_reservation.items.count(),
            1,
        )
        self.assertEqual(
            self.other_reservation.current_item.pk,
            self.other_item.pk,
        )

    def test_sealed_snapshot_commit_preserves_children(self):
        self.assertTrue(connection.get_autocommit())

        with transaction.atomic():
            self.other_reservation.items.filter(
                is_current=True,
            ).update(is_current=False)

            item = self.create_sealed_snapshot(
                self.other_reservation,
            )

        self.assertTrue(connection.get_autocommit())

        item.refresh_from_db()

        self.assertTrue(item.is_sealed)
        self.assertEqual(item.side_items.count(), 1)
        self.assertEqual(item.drink_items.count(), 1)
        self.assertEqual(item.total_price, 390000)

    def test_unsealed_autocommit_insert_is_rejected(self):
        self.assertTrue(connection.get_autocommit())

        with self.assertRaises(IntegrityError) as caught:
            self.create_open_snapshot(
                self.other_reservation,
                is_current=False,
            )

        self.assertEqual(
            caught.exception.__cause__.sqlstate,
            '23514',
        )

        self.assertIn(
            'Reservation snapshot must be sealed before commit',
            str(caught.exception),
        )

        self.assertEqual(
            self.other_reservation.items.count(),
            1,
        )
        self.assertEqual(
            self.other_reservation.current_item.pk,
            self.other_item.pk,
        )

    def test_explicit_rollback_removes_unsealed_snapshot_and_children(self):
        with transaction.atomic():
            self.other_reservation.items.filter(
                is_current=True,
            ).update(is_current=False)

            item = self.create_open_snapshot(
                self.other_reservation,
            )

            self.append_children(item)

            item_id = item.pk

            transaction.set_rollback(True)

        self.assertFalse(
            ReservationItem.objects.filter(
                pk=item_id,
            ).exists(),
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

    def test_reservation_without_current_revision_is_rejected(self):
        menu = Menu.objects.create(
            date=date(2099, 1, 6),
            food=self.food,
            category=self.category,
        )

        self.assert_rejected(
            lambda: Reservation.objects.create(
                user=self.user,
                menu=menu,
            ),
            'Reservation must have a current revision',
        )

        self.assertFalse(
            Reservation.objects.filter(
                user=self.user,
                menu=menu,
            ).exists(),
        )

    def test_retiring_last_current_revision_is_rejected(self):
        self.assert_rejected(
            lambda: ReservationItem.objects.filter(
                pk=self.item.pk,
            ).update(is_current=False),
            'Reservation must have a current revision',
        )

        self.item.refresh_from_db()

        self.assertTrue(self.item.is_current)
        self.assertTrue(self.item.is_sealed)

    def test_status_only_cancellation_is_rejected(self):
        self.assert_rejected(
            lambda: Reservation.objects.filter(
                pk=self.reservation.pk,
            ).update(status=Reservation.Status.CANCELLED),
            'Reservation status does not match current revision',
        )

        self.reservation.refresh_from_db()

        self.assertEqual(
            self.reservation.status,
            Reservation.Status.RESERVED,
        )

        self.assertEqual(
            self.reservation.total_price,
            390000,
        )

    def test_invalid_reservation_status_is_rejected(self):
        self.assert_rejected(
            lambda: Reservation.objects.filter(
                pk=self.reservation.pk,
            ).update(status='bad'),
            'Invalid reservation status',
        )

        self.reservation.refresh_from_db()

        self.assertEqual(
            self.reservation.status,
            Reservation.Status.RESERVED,
        )

    def test_cancelled_revision_for_active_reservation_is_rejected(self):
        def operation():
            self.reservation.items.filter(
                is_current=True,
            ).update(is_current=False)

            self.create_sealed_snapshot(
                self.reservation,
                is_cancelled=True,
            )

        self.assert_rejected(
            operation,
            'Reservation status does not match current revision',
        )

        self.assertEqual(
            self.reservation.current_item.pk,
            self.item.pk,
        )

        self.assertEqual(
            self.reservation.items.count(),
            1,
        )

    def test_atomic_reservation_creation_with_revision_is_allowed(self):
        menu = Menu.objects.create(
            date=date(2099, 1, 6),
            food=self.food,
            category=self.category,
        )

        with transaction.atomic():
            reservation = Reservation.objects.create(
                user=self.user,
                menu=menu,
            )

            item = self.create_sealed_snapshot(
                reservation,
            )

        reservation.refresh_from_db()

        self.assertEqual(
            reservation.current_item.pk,
            item.pk,
        )

        self.assertEqual(
            reservation.total_price,
            390000,
        )

    def test_atomic_cancellation_with_revision_is_allowed(self):
        with transaction.atomic():
            self.reservation.items.filter(
                is_current=True,
            ).update(is_current=False)

            cancelled = self.create_sealed_snapshot(
                self.reservation,
                is_cancelled=True,
            )

            Reservation.objects.filter(
                pk=self.reservation.pk,
            ).update(status=Reservation.Status.CANCELLED)

        self.reservation.refresh_from_db()
        self.item.refresh_from_db()

        self.assertEqual(
            self.reservation.status,
            Reservation.Status.CANCELLED,
        )

        self.assertEqual(
            self.reservation.current_item.pk,
            cancelled.pk,
        )

        self.assertFalse(self.item.is_current)
        self.assertTrue(self.item.is_sealed)

        self.assertEqual(
            self.item.total_price,
            390000,
        )

        self.assertEqual(
            self.reservation.total_price,
            0,
        )

        self.assertEqual(
            self.reservation.items.count(),
            2,
        )

    def test_revision_replacement_rollback_preserves_current_state(self):
        with transaction.atomic():
            self.reservation.items.filter(
                is_current=True,
            ).update(is_current=False)

            replacement = self.create_sealed_snapshot(
                self.reservation,
                is_cancelled=True,
            )

            Reservation.objects.filter(
                pk=self.reservation.pk,
            ).update(status=Reservation.Status.CANCELLED)

            replacement_id = replacement.pk

            transaction.set_rollback(True)

        self.reservation.refresh_from_db()
        self.item.refresh_from_db()

        self.assertTrue(self.item.is_current)

        self.assertEqual(
            self.reservation.status,
            Reservation.Status.RESERVED,
        )

        self.assertEqual(
            self.reservation.current_item.pk,
            self.item.pk,
        )

        self.assertEqual(
            self.reservation.total_price,
            390000,
        )

        self.assertFalse(
            ReservationItem.objects.filter(
                pk=replacement_id,
            ).exists(),
        )
