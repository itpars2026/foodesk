from rest_framework.exceptions import ValidationError

from django.db import connection
from django.test import TestCase
from django.test.utils import CaptureQueriesContext

from core.models import CustomUser
from food.models import (
    Menu,
    MenuStatus,
    Reservation,
    ReservationDrinkItem,
    ReservationItem,
    ReservationSideItem,
)
from food.services import create_reservations, revise_reservation
from food.tests.reservations import test_batch_pricing_performance as pricing_tests


class BatchExistingPerformanceTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        pricing_tests.BatchPricingPerformanceTests.setUpTestData.__func__(cls)

        cls.other_user = CustomUser.objects.create_user(
            username='batch-existing-other',
        )

    rows = pricing_tests.BatchPricingPerformanceTests.rows

    def create(self, rows, user=None):
        return create_reservations(
            user if user is not None else self.user,
            rows,
            cutoff_hour=10,
        )

    def assert_no_reservations(self):
        self.assertFalse(
            Reservation.objects.filter(user=self.user).exists(),
        )
        self.assertFalse(
            ReservationItem.objects.filter(
                reservation__user=self.user,
            ).exists(),
        )
        self.assertFalse(
            ReservationSideItem.objects.filter(
                reservation_item__reservation__user=self.user,
            ).exists(),
        )
        self.assertFalse(
            ReservationDrinkItem.objects.filter(
                reservation_item__reservation__user=self.user,
            ).exists(),
        )

    def assert_duplicate_error(self, exception, menu):
        expected = f'برای منوی {menu.category.name} در تاریخ {menu.date} قبلاً رزرو ثبت شده است.'

        self.assertEqual(
            exception.detail,
            {'menu': expected},
        )

        self.assertEqual(
            exception.get_codes(),
            {'menu': 'invalid'},
        )

    def assert_lookup_scaling(self, mode, size):
        rows = self.rows(
            list(reversed(self.menus[:size])),
            mode,
        )

        with CaptureQueriesContext(connection) as captured:
            result = self.create(rows)

        reads = [
            entry['sql']
            for entry in captured.captured_queries
            if entry['sql'].lstrip().upper().startswith('SELECT')
            and 'FROM "food_reservation"' in entry['sql']
            and 'FOR UPDATE' not in entry['sql'].upper()
        ]

        self.assertEqual(len(reads), 1)

        self.assertIn('"user_id"', reads[0])
        self.assertIn('"menu_id"', reads[0])
        self.assertIn(' IN ', reads[0].upper())

        self.assertEqual(
            [reservation.menu_id for reservation in result],
            [row['menu'].pk for row in rows],
        )

        expected = {
            'food_only': 220000,
            'legacy': 270000,
            'multiselect': 301000,
        }[mode]

        for reservation in result:
            self.assertEqual(
                reservation.total_price,
                expected,
            )
            self.assertTrue(
                reservation.current_item.is_sealed,
            )

    def test_food_only_uses_one_existing_lookup(self):
        self.assert_lookup_scaling('food_only', 12)

    def test_legacy_uses_one_existing_lookup(self):
        self.assert_lookup_scaling('legacy', 12)

    def test_multiselect_uses_one_existing_lookup(self):
        self.assert_lookup_scaling('multiselect', 12)

    def test_single_reservation_uses_one_existing_lookup(self):
        self.assert_lookup_scaling('multiselect', 1)

    def test_duplicate_menu_inside_batch_rolls_back(self):
        rows = self.rows(
            [self.menus[0], self.menus[1], self.menus[0]],
            'multiselect',
        )

        with self.assertRaises(ValidationError) as caught:
            self.create(rows)

        self.assert_duplicate_error(
            caught.exception,
            self.menus[0],
        )

        self.assert_no_reservations()

    def test_existing_reservation_preserves_financial_history(self):
        original = self.create(
            self.rows([self.menus[0]], 'multiselect'),
        )[0]

        before = list(
            original.items.order_by('pk').values(),
        )

        side_before = list(
            ReservationSideItem.objects.filter(
                reservation_item__reservation=original,
            )
            .order_by('pk')
            .values(),
        )

        drink_before = list(
            ReservationDrinkItem.objects.filter(
                reservation_item__reservation=original,
            )
            .order_by('pk')
            .values(),
        )

        with self.assertRaises(ValidationError) as caught:
            self.create(
                self.rows(
                    [self.menus[1], self.menus[0]],
                    'multiselect',
                ),
            )

        self.assert_duplicate_error(
            caught.exception,
            self.menus[0],
        )

        self.assertEqual(
            Reservation.objects.filter(user=self.user).count(),
            1,
        )

        self.assertEqual(
            list(original.items.order_by('pk').values()),
            before,
        )

        self.assertEqual(
            list(
                ReservationSideItem.objects.filter(
                    reservation_item__reservation=original,
                )
                .order_by('pk')
                .values(),
            ),
            side_before,
        )

        self.assertEqual(
            list(
                ReservationDrinkItem.objects.filter(
                    reservation_item__reservation=original,
                )
                .order_by('pk')
                .values(),
            ),
            drink_before,
        )

        self.assertEqual(original.total_price, 301000)

    def test_cancelled_reservation_still_blocks_create(self):
        reservation = self.create(
            self.rows([self.menus[0]], 'legacy'),
        )[0]

        revise_reservation(
            reservation,
            {},
            cancelled=True,
            cutoff_hour=10,
        )

        reservation.refresh_from_db()

        self.assertEqual(
            reservation.status,
            Reservation.Status.CANCELLED,
        )

        before = list(
            reservation.items.order_by('pk').values(),
        )

        with self.assertRaises(ValidationError) as caught:
            self.create(
                self.rows([self.menus[0]], 'legacy'),
            )

        self.assert_duplicate_error(
            caught.exception,
            self.menus[0],
        )

        self.assertEqual(
            list(
                reservation.items.order_by('pk').values(),
            ),
            before,
        )

        self.assertEqual(reservation.total_price, 0)
        self.assertEqual(reservation.items.count(), 2)

    def test_other_user_reservation_does_not_block_create(self):
        other = self.create(
            self.rows([self.menus[0]], 'legacy'),
            user=self.other_user,
        )[0]

        own = self.create(
            self.rows([self.menus[0]], 'legacy'),
        )[0]

        self.assertNotEqual(other.pk, own.pk)

        self.assertEqual(
            Reservation.objects.filter(
                menu=self.menus[0],
            ).count(),
            2,
        )

        self.assertEqual(other.total_price, 270000)
        self.assertEqual(own.total_price, 270000)

    def test_earlier_building_error_precedes_later_duplicate(self):
        original = self.create(
            self.rows([self.menus[0]], 'legacy'),
        )[0]

        rows = self.rows(
            [self.menus[1], self.menus[0]],
            'legacy',
        )

        rows[0]['building'] = None

        with self.assertRaises(ValidationError) as caught:
            self.create(rows)

        self.assertEqual(
            caught.exception.detail,
            {'building': 'انتخاب ساختمان الزامی است.'},
        )

        self.assertEqual(
            list(
                Reservation.objects.filter(
                    user=self.user,
                ).values_list('pk', flat=True),
            ),
            [original.pk],
        )

        self.assertEqual(original.items.count(), 1)

    def test_unavailable_menu_error_precedes_duplicate(self):
        original = self.create(
            self.rows([self.menus[0]], 'legacy'),
        )[0]

        Menu.objects.filter(
            pk=self.menus[0].pk,
        ).update(
            status=MenuStatus.CANCELLED,
        )

        with self.assertRaises(ValidationError) as caught:
            self.create(
                self.rows([self.menus[0]], 'legacy'),
            )

        self.assertEqual(
            caught.exception.detail,
            {'menu': 'این منو برای رزرو در دسترس نیست.'},
        )

        self.assertEqual(original.items.count(), 1)
        self.assertEqual(original.total_price, 270000)
