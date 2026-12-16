from rest_framework.test import APIClient

from django.db import connection
from django.test import TestCase
from django.test.utils import CaptureQueriesContext

from datetime import date
from unittest.mock import patch

from core.models import Building, CustomUser
from food.models import (
    Drink,
    Food,
    Holiday,
    Menu,
    MenuCategory,
    Reservation,
    ReservationDrinkItem,
    ReservationItem,
    ReservationSideItem,
    Side,
)
from food.selectors.holidays import holiday_preview_reservations
from food.services import revise_reservation
from food.tests import prepare_monthly_prices

DAY = date(2099, 1, 5)
URL = '/api/v1/menus/holidays/preview'


class HolidayPreviewPerformanceTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.admin = CustomUser.objects.create_superuser(
            username='holiday-performance-admin',
            password='test-password',
        )

        cls.owner = CustomUser.objects.create_user(
            username='holiday-performance-owner',
        )

        cls.building = Building.objects.create(number='2101')

        cls.food = Food.objects.create(
            name='Holiday preview food',
            price=100000,
            container_price=10000,
        )

        cls.side = Side.objects.create(
            name='Holiday preview side',
            price=20000,
        )

        cls.drink = Drink.objects.create(
            name='Holiday preview drink',
            price=10000,
        )

        cls.menus = []

        for index in range(10):
            category = MenuCategory.objects.create(
                name=f'Holiday performance {index}',
                slug=f'holiday-performance-{index}',
            )

            cls.menus.append(
                Menu.objects.create(
                    date=DAY,
                    food=cls.food,
                    category=category,
                )
            )

        prepare_monthly_prices(*cls.menus)

    def setUp(self):
        self.client = APIClient()
        self.client.force_authenticate(user=self.admin)

    def make_revision(self, reservation, quantity):
        item = ReservationItem.objects.create(
            reservation=reservation,
            building=self.building,
            building_number_snapshot=self.building.number,
            food_price=110000,
            food_quantity=quantity,
            is_sealed=False,
        )

        ReservationSideItem.objects.create(
            reservation_item=item,
            side=self.side,
            quantity=2,
            unit_price=20000,
        )

        ReservationDrinkItem.objects.create(
            reservation_item=item,
            drink=self.drink,
            quantity=1,
            unit_price=10000,
        )

        item.is_sealed = True
        item.save(update_fields=('is_sealed',))

        return item

    def make_reservation(self, menu=None, user=None):
        reservation = Reservation.objects.create(
            user=user or self.owner,
            menu=menu or self.menus[0],
        )

        previous = self.make_revision(reservation, 1)

        previous.is_current = False
        previous.save(
            update_fields=('is_current', 'datetime_modified'),
        )

        self.make_revision(reservation, 2)

        return reservation

    def get_preview(self, day=DAY):
        with patch(
            'django.utils.timezone.localdate',
            return_value=date(2100, 1, 1),
        ):
            return self.client.get(
                URL,
                {'date': day.isoformat()},
            )

    def assert_preview(self, response, count, users, total):
        self.assertEqual(response.status_code, 200, response.data)

        self.assertEqual(
            response.json(),
            {
                'date': DAY.isoformat(),
                'is_holiday': False,
                'reservation_count': count,
                'affected_users': users,
                'total_toman': total,
            },
        )

    def test_preview_query_count_is_constant(self):
        self.make_reservation()

        with self.assertNumQueries(5):
            first = self.get_preview()

        self.assert_preview(first, 1, 1, 270000)

        for index in range(9):
            user = CustomUser.objects.create_user(
                username=f'holiday-preview-user-{index}',
            )

            self.make_reservation(user=user)

        with self.assertNumQueries(5):
            second = self.get_preview()

        self.assert_preview(second, 10, 10, 2700000)

    def test_multiple_categories_count_unique_users(self):
        for menu in self.menus:
            self.make_reservation(menu=menu)

        with self.assertNumQueries(5):
            response = self.get_preview()

        self.assert_preview(response, 10, 1, 2700000)

    def test_preview_matches_original_financial_properties(self):
        for menu in self.menus:
            self.make_reservation(menu=menu)

        original = list(
            Reservation.objects.on_date(DAY).reserved(),
        )

        expected_total = sum(reservation.total_price for reservation in original)

        expected_users = len({reservation.user_id for reservation in original})

        response = self.get_preview()

        self.assert_preview(
            response,
            len(original),
            expected_users,
            expected_total,
        )

    def test_prefetch_loads_only_current_active_revision(self):
        self.make_reservation()

        with self.assertNumQueries(4):
            reservations = list(
                holiday_preview_reservations(DAY),
            )

        self.assertEqual(len(reservations), 1)

        with self.assertNumQueries(0):
            items = reservations[0].holiday_preview_current_items

            self.assertEqual(len(items), 1)
            self.assertTrue(items[0].is_current)
            self.assertFalse(items[0].is_cancelled)

            self.assertEqual(
                items[0].total_price,
                270000,
            )

    def test_cancelled_reservations_are_excluded(self):
        cancelled = self.make_reservation(
            menu=self.menus[0],
        )

        self.make_reservation(
            menu=self.menus[1],
        )

        revise_reservation(
            cancelled,
            {},
            cancelled=True,
            cutoff_hour=10,
        )

        self.assert_preview(
            self.get_preview(),
            1,
            1,
            270000,
        )

    def test_preview_uses_snapshot_not_current_catalog_prices(self):
        self.make_reservation()

        Food.objects.filter(pk=self.food.pk).update(
            price=900000,
        )

        Side.objects.filter(pk=self.side.pk).update(
            price=90000,
        )

        Drink.objects.filter(pk=self.drink.pk).update(
            price=80000,
        )

        self.assert_preview(
            self.get_preview(),
            1,
            1,
            270000,
        )

    def test_preview_does_not_modify_database(self):
        reservation = self.make_reservation()

        before = list(
            reservation.items.order_by('pk').values(),
        )

        with CaptureQueriesContext(connection) as captured:
            response = self.get_preview()

        self.assert_preview(response, 1, 1, 270000)

        for query in captured.captured_queries:
            self.assertTrue(
                query['sql'].lstrip().upper().startswith('SELECT'),
                query['sql'],
            )

        after = list(
            reservation.items.order_by('pk').values(),
        )

        self.assertEqual(after, before)
        self.assertFalse(Holiday.objects.filter(date=DAY).exists())

    def test_empty_day_returns_zero_totals(self):
        with self.assertNumQueries(2):
            response = self.get_preview()

        self.assert_preview(response, 0, 0, 0)

    def test_existing_holiday_returns_zero_active_totals(self):
        reservation = self.make_reservation()

        Holiday.objects.create(
            date=DAY,
            description='Holiday preview verification',
            created_by=self.admin,
        )

        with self.assertNumQueries(2):
            response = self.get_preview()

        self.assertEqual(response.status_code, 200)

        self.assertEqual(
            response.json(),
            {
                'date': DAY.isoformat(),
                'is_holiday': True,
                'reservation_count': 0,
                'affected_users': 0,
                'total_toman': 0,
            },
        )

        reservation.refresh_from_db()

        self.assertEqual(
            reservation.status,
            Reservation.Status.CANCELLED,
        )

        self.assertEqual(reservation.total_price, 0)
        self.assertEqual(reservation.items.count(), 3)

    def test_employee_cannot_access_holiday_preview(self):
        self.client.force_authenticate(user=self.owner)

        response = self.get_preview()

        self.assertEqual(response.status_code, 403)

    def test_future_date_validation_is_preserved(self):
        response = self.get_preview(
            date(2100, 1, 2),
        )

        self.assertEqual(response.status_code, 400)
        self.assertIn('date', response.data)
