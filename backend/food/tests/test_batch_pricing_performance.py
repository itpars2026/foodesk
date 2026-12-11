from rest_framework.exceptions import ValidationError

from django.db import IntegrityError, connection, transaction
from django.test import TestCase
from django.test.utils import CaptureQueriesContext
from django.utils import timezone

from datetime import date

from core.models import Building, CustomUser
from food.models import (
    Drink,
    DrinkPrice,
    Food,
    FoodPrice,
    Menu,
    MenuCategory,
    PricingPeriod,
    Reservation,
    ReservationItem,
    Side,
    SidePrice,
)
from food.services import create_reservations, revise_reservation
from food.services.pricing import ReservationPricing, _BatchMonthlyPrices
from food.tests import prepare_monthly_prices


class BatchPricingPerformanceTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.user = CustomUser.objects.create_user(
            username='batch-price-user',
        )

        cls.actor = CustomUser.objects.create_user(
            username='batch-price-admin',
            is_superuser=True,
            is_staff=True,
            must_change_password=False,
        )

        cls.building = Building.objects.create(
            number='2101',
        )

        cls.food = Food.objects.create(
            name='Batch price food',
            price=100000,
            container_price=10000,
        )

        cls.side = Side.objects.create(
            name='Batch price side',
            price=20000,
        )

        cls.drink = Drink.objects.create(
            name='Batch price drink',
            price=10000,
        )

        cls.second_side = Side.objects.create(
            name='Batch price second side',
            price=15000,
        )

        cls.second_drink = Drink.objects.create(
            name='Batch price second drink',
            price=8000,
        )

        cls.menus = []

        for index in range(12):
            category = MenuCategory.objects.create(
                name=f'Batch price category {index}',
                slug=f'batch-price-{index}',
                sort_order=index,
            )

            cls.menus.append(
                Menu.objects.create(
                    food=cls.food,
                    category=category,
                    date=date(2099, 1, 5),
                )
            )

        cls.next_menu = Menu.objects.create(
            food=cls.food,
            category=cls.menus[0].category,
            date=date(2099, 2, 5),
        )

        prepare_monthly_prices(
            *cls.menus,
            cls.next_menu,
        )

        cls.period = PricingPeriod.objects.covering_date(
            cls.menus[0].date,
        ).get()

        cls.next_period = PricingPeriod.objects.covering_date(
            cls.next_menu.date,
        ).get()

    def set_month_prices(
        self,
        period,
        *,
        food_price,
        container_price,
        side_price,
        drink_price,
    ):
        period.is_locked = False
        period.locked_at = None
        period.locked_by = None

        period.save(
            update_fields=(
                'is_locked',
                'locked_at',
                'locked_by',
            ),
        )

        FoodPrice.objects.filter(
            period=period,
            food=self.food,
        ).update(
            price=food_price,
            container_price=container_price,
        )

        SidePrice.objects.filter(
            period=period,
            side=self.side,
        ).update(price=side_price)

        DrinkPrice.objects.filter(
            period=period,
            drink=self.drink,
        ).update(price=drink_price)

        period.is_locked = True
        period.locked_at = timezone.now()
        period.locked_by = self.actor

        period.save(
            update_fields=(
                'is_locked',
                'locked_at',
                'locked_by',
            ),
        )

    def rows(self, menus, mode='multiselect'):
        result = []

        for menu in menus:
            row = {
                'menu': menu,
                'building': self.building,
                'food_quantity': 2,
            }

            if mode == 'legacy':
                row.update(
                    {
                        'side': self.side,
                        'side_quantity': 2,
                        'drink': self.drink,
                        'drink_quantity': 1,
                    }
                )

            elif mode == 'multiselect':
                row.update(
                    {
                        'sides': [
                            {'side': self.side, 'quantity': 2},
                            {'side': self.second_side, 'quantity': 1},
                        ],
                        'drinks': [
                            {'drink': self.drink, 'quantity': 1},
                            {'drink': self.second_drink, 'quantity': 2},
                        ],
                    }
                )

            result.append(row)

        return result

    def price_query_counts(self, captured):
        tables = (
            'food_foodprice',
            'food_sideprice',
            'food_drinkprice',
        )

        return {
            table: sum(
                f'FROM "{table}"' in entry['sql'] and entry['sql'].lstrip().upper().startswith('SELECT')
                for entry in captured
            )
            for table in tables
        }

    def assert_price_scaling(self, mode, size, expected):
        rows = self.rows(self.menus[:size], mode)

        with CaptureQueriesContext(connection) as captured:
            result = create_reservations(
                self.user,
                rows,
                cutoff_hour=10,
            )

        self.assertEqual(len(result), size)

        self.assertEqual(
            self.price_query_counts(captured.captured_queries),
            expected,
        )

        totals = {
            'food_only': 220000,
            'legacy': 270000,
            'multiselect': 301000,
        }

        for reservation in result:
            self.assertEqual(
                reservation.total_price,
                totals[mode],
            )

            self.assertTrue(
                reservation.current_item.is_sealed,
            )

    def test_food_only_uses_one_price_query(self):
        self.assert_price_scaling(
            'food_only',
            12,
            {
                'food_foodprice': 1,
                'food_sideprice': 0,
                'food_drinkprice': 0,
            },
        )

    def test_legacy_uses_three_price_queries(self):
        self.assert_price_scaling(
            'legacy',
            12,
            {
                'food_foodprice': 1,
                'food_sideprice': 1,
                'food_drinkprice': 1,
            },
        )

    def test_multiselect_uses_three_price_queries(self):
        self.assert_price_scaling(
            'multiselect',
            12,
            {
                'food_foodprice': 1,
                'food_sideprice': 1,
                'food_drinkprice': 1,
            },
        )

    def test_monthly_projection_matches_standard_lookup(self):
        menu = self.menus[0]

        rows = self.rows([menu], 'multiselect')

        with transaction.atomic():
            periods = ReservationPricing.lock_periods([menu])

            period = periods[menu.date]

            context = _BatchMonthlyPrices(
                {menu.pk: menu},
                periods,
                rows,
            )

            kwargs = {
                'side_selections': [
                    (self.side, 2),
                    (self.second_side, 1),
                ],
                'drink_selections': [
                    (self.drink, 1),
                    (self.second_drink, 2),
                ],
            }

            expected = ReservationPricing.monthly(
                menu,
                period,
                None,
                None,
                **kwargs,
            )

            with self.assertNumQueries(0):
                actual = ReservationPricing.monthly(
                    menu,
                    period,
                    None,
                    None,
                    batch_prices=context,
                    **kwargs,
                )

        self.assertEqual(expected, actual)

    def test_prices_are_isolated_between_service_months(self):
        self.set_month_prices(
            self.next_period,
            food_price=200000,
            container_price=20000,
            side_price=40000,
            drink_price=30000,
        )

        rows = self.rows(
            [self.next_menu, self.menus[0]],
            'legacy',
        )

        with CaptureQueriesContext(connection) as captured:
            reservations = create_reservations(
                self.user,
                rows,
                cutoff_hour=10,
            )

        self.assertEqual(
            self.price_query_counts(captured.captured_queries),
            {
                'food_foodprice': 1,
                'food_sideprice': 1,
                'food_drinkprice': 1,
            },
        )

        self.assertEqual(
            [item.menu_id for item in reservations],
            [self.next_menu.pk, self.menus[0].pk],
        )

        self.assertEqual(
            [item.total_price for item in reservations],
            [550000, 270000],
        )

        self.assertEqual(
            reservations[0].current_item.food_price,
            220000,
        )

        self.assertEqual(
            reservations[1].current_item.food_price,
            110000,
        )

    def test_zero_prices_are_not_treated_as_missing(self):
        self.set_month_prices(
            self.period,
            food_price=0,
            container_price=0,
            side_price=0,
            drink_price=0,
        )

        reservations = create_reservations(
            self.user,
            self.rows(self.menus[:2], 'legacy'),
            cutoff_hour=10,
        )

        for reservation in reservations:
            self.assertEqual(reservation.total_price, 0)

            current = reservation.current_item

            self.assertEqual(current.food_price, 0)
            self.assertEqual(current.side_price, 0)
            self.assertEqual(current.drink_price, 0)

            self.assertTrue(current.is_sealed)
            self.assertFalse(current.is_cancelled)

    def test_missing_side_price_rolls_back_complete_batch(self):
        unpriced = Side.objects.create(
            name='Unpriced batch side',
            price=9000,
        )

        rows = self.rows(self.menus[:2], 'legacy')
        rows[1]['side'] = unpriced

        with self.assertRaises(ValidationError) as caught:
            create_reservations(
                self.user,
                rows,
                cutoff_hour=10,
            )

        self.assertIn('sides', caught.exception.detail)

        self.assertFalse(
            Reservation.objects.filter(
                user=self.user,
            ).exists(),
        )

        self.assertFalse(
            ReservationItem.objects.filter(
                reservation__user=self.user,
            ).exists(),
        )

    def test_missing_drink_price_rolls_back_complete_batch(self):
        unpriced = Drink.objects.create(
            name='Unpriced batch drink',
            price=9000,
        )

        rows = self.rows(self.menus[:2], 'legacy')
        rows[1]['drink'] = unpriced

        with self.assertRaises(ValidationError) as caught:
            create_reservations(
                self.user,
                rows,
                cutoff_hour=10,
            )

        self.assertIn('drinks', caught.exception.detail)

        self.assertFalse(
            Reservation.objects.filter(
                user=self.user,
            ).exists(),
        )

    def test_missing_food_price_keeps_database_guard(self):
        unpriced = Food.objects.create(
            name='Unpriced batch food',
            price=50000,
            container_price=10000,
        )

        menu = Menu.objects.create(
            food=unpriced,
            category=MenuCategory.objects.create(
                name='Unpriced batch category',
                slug='unpriced-batch-category',
            ),
            date=self.menus[0].date,
        )

        rows = self.rows(
            [self.menus[0], menu],
            'food_only',
        )

        with self.assertRaises(IntegrityError) as caught:
            create_reservations(
                self.user,
                rows,
                cutoff_hour=10,
            )

        self.assertEqual(
            caught.exception.__cause__.sqlstate,
            '23514',
        )

        self.assertIn(
            'Reservation requires a monthly food price',
            str(caught.exception),
        )

        self.assertFalse(
            Reservation.objects.filter(
                user=self.user,
            ).exists(),
        )

    def test_revision_and_cancellation_keep_original_path(self):
        reservation = create_reservations(
            self.user,
            self.rows(self.menus[:1], 'legacy'),
            cutoff_hour=10,
        )[0]

        previous = reservation.current_item

        revise_reservation(
            reservation,
            {'food_quantity': 3},
            cutoff_hour=10,
        )

        reservation.refresh_from_db()
        previous.refresh_from_db()

        self.assertEqual(reservation.total_price, 380000)
        self.assertFalse(previous.is_current)
        self.assertTrue(previous.is_sealed)
        self.assertEqual(previous.food_quantity, 2)

        revise_reservation(
            reservation,
            {},
            cancelled=True,
            cutoff_hour=10,
        )

        reservation.refresh_from_db()

        self.assertEqual(reservation.total_price, 0)
        self.assertEqual(reservation.items.count(), 3)
        self.assertTrue(reservation.current_item.is_sealed)

    def test_legacy_integer_product_ids_remain_supported(self):
        rows = self.rows(
            self.menus[:2],
            'legacy',
        )

        for row in rows:
            row['side'] = self.side.pk
            row['drink'] = self.drink.pk

        reservations = create_reservations(
            self.user,
            rows,
            cutoff_hour=10,
        )

        self.assertEqual(
            [reservation.total_price for reservation in reservations],
            [270000, 270000],
        )

    def test_catalog_repricing_does_not_change_batch_snapshots(self):
        Food.objects.filter(pk=self.food.pk).update(
            price=900000,
        )

        Side.objects.filter(pk=self.side.pk).update(
            price=90000,
        )

        Drink.objects.filter(pk=self.drink.pk).update(
            price=80000,
        )

        reservations = create_reservations(
            self.user,
            self.rows(self.menus[:2], 'legacy'),
            cutoff_hour=10,
        )

        self.assertEqual(
            [reservation.total_price for reservation in reservations],
            [270000, 270000],
        )
