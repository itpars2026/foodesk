from django.db.models import Exists, OuterRef
from django.test import SimpleTestCase

from datetime import date

from food.models import (
    DrinkPrice,
    FoodPrice,
    Menu,
    PricingPeriod,
    SidePrice,
)
from food.querysets import (
    MonthlyPriceQuerySet,
    PricingPeriodQuerySet,
)

DAY = date(2099, 1, 5)


class PricingPeriodQuerySetTests(SimpleTestCase):
    def assert_same_query(self, actual, expected):
        self.assertEqual(
            actual.query.sql_with_params(),
            expected.query.sql_with_params(),
        )

    def test_manager_registration(self):
        self.assertIsInstance(
            PricingPeriod.objects.all(),
            PricingPeriodQuerySet,
        )

    def test_default_manager_is_unfiltered(self):
        self.assert_same_query(
            PricingPeriod.objects.all(),
            PricingPeriod._base_manager.all(),
        )

    def test_locked(self):
        self.assert_same_query(
            PricingPeriod.objects.locked(),
            PricingPeriod.objects.filter(is_locked=True),
        )

    def test_unlocked(self):
        self.assert_same_query(
            PricingPeriod.objects.unlocked(),
            PricingPeriod.objects.filter(is_locked=False),
        )

    def test_for_month(self):
        self.assert_same_query(
            PricingPeriod.objects.for_month(1405, 9),
            PricingPeriod.objects.filter(
                jalali_year=1405,
                jalali_month=9,
            ),
        )

    def test_covering_date(self):
        self.assert_same_query(
            PricingPeriod.objects.covering_date(DAY),
            PricingPeriod.objects.filter(
                gregorian_start__lte=DAY,
                gregorian_end_exclusive__gt=DAY,
            ),
        )

    def test_covering_date_and_locked(self):
        self.assert_same_query(
            PricingPeriod.objects.covering_date(DAY).locked(),
            PricingPeriod.objects.filter(
                gregorian_start__lte=DAY,
                gregorian_end_exclusive__gt=DAY,
            ).filter(is_locked=True),
        )

    def test_locked_filter_does_not_take_database_lock(self):
        self.assertFalse(PricingPeriod.objects.locked().query.select_for_update)

    def test_explicit_select_for_update_is_preserved(self):
        self.assertTrue(PricingPeriod.objects.select_for_update().covering_date(DAY).query.select_for_update)

    def test_covering_date_supports_outer_ref(self):
        actual = Menu.objects.annotate(
            has_period=Exists(PricingPeriod.objects.covering_date(OuterRef('date'))),
        )

        expected = Menu.objects.annotate(
            has_period=Exists(
                PricingPeriod.objects.filter(
                    gregorian_start__lte=OuterRef('date'),
                    gregorian_end_exclusive__gt=OuterRef('date'),
                )
            ),
        )

        self.assert_same_query(actual, expected)


class MonthlyPriceQuerySetTests(SimpleTestCase):
    models = (FoodPrice, SidePrice, DrinkPrice)

    def assert_same_query(self, actual, expected):
        self.assertEqual(
            actual.query.sql_with_params(),
            expected.query.sql_with_params(),
        )

    def test_manager_registration(self):
        for model in self.models:
            with self.subTest(model=model.__name__):
                self.assertIsInstance(
                    model.objects.all(),
                    MonthlyPriceQuerySet,
                )

    def test_default_managers_are_unfiltered(self):
        for model in self.models:
            with self.subTest(model=model.__name__):
                self.assert_same_query(
                    model.objects.all(),
                    model._base_manager.all(),
                )

    def test_for_period(self):
        period = PricingPeriod(pk=123)

        for model in self.models:
            with self.subTest(model=model.__name__):
                self.assert_same_query(
                    model.objects.for_period(period),
                    model.objects.filter(period=period),
                )

    def test_for_period_id(self):
        for model in self.models:
            with self.subTest(model=model.__name__):
                self.assert_same_query(
                    model.objects.for_period_id(123),
                    model.objects.filter(period_id=123),
                )

    def test_in_locked_period(self):
        for model in self.models:
            with self.subTest(model=model.__name__):
                self.assert_same_query(
                    model.objects.in_locked_period(),
                    model.objects.filter(
                        period__is_locked=True,
                    ),
                )

    def test_covering_date(self):
        for model in self.models:
            with self.subTest(model=model.__name__):
                self.assert_same_query(
                    model.objects.covering_date(DAY),
                    model.objects.filter(
                        period__gregorian_start__lte=DAY,
                        period__gregorian_end_exclusive__gt=DAY,
                    ),
                )

    def test_chainable_filters(self):
        for model in self.models:
            with self.subTest(model=model.__name__):
                self.assert_same_query(
                    model.objects.for_period_id(123).in_locked_period(),
                    model.objects.filter(period_id=123).filter(period__is_locked=True),
                )

    def test_period_id_supports_outer_ref(self):
        for model in self.models:
            with self.subTest(model=model.__name__):
                actual = PricingPeriod.objects.annotate(
                    has_prices=Exists(model.objects.for_period_id(OuterRef('pk'))),
                )

                expected = PricingPeriod.objects.annotate(
                    has_prices=Exists(
                        model.objects.filter(
                            period_id=OuterRef('pk'),
                        )
                    ),
                )

                self.assert_same_query(actual, expected)

    def test_covering_date_supports_outer_ref(self):
        for model in self.models:
            with self.subTest(model=model.__name__):
                actual = Menu.objects.annotate(
                    has_prices=Exists(model.objects.covering_date(OuterRef('date'))),
                )

                expected = Menu.objects.annotate(
                    has_prices=Exists(
                        model.objects.filter(
                            period__gregorian_start__lte=OuterRef('date'),
                            period__gregorian_end_exclusive__gt=OuterRef('date'),
                        )
                    ),
                )

                self.assert_same_query(actual, expected)

    def test_explicit_lock_is_preserved(self):
        for model in self.models:
            with self.subTest(model=model.__name__):
                self.assertTrue(model.objects.select_for_update().for_period_id(123).query.select_for_update)
