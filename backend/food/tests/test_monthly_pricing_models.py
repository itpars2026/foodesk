from django.contrib.auth import get_user_model
from django.contrib.auth.models import Permission
from django.db import IntegrityError, transaction
from django.db.models.deletion import ProtectedError
from django.test import TestCase
from django.utils import timezone

from food.models import (
    Drink,
    DrinkPrice,
    Food,
    FoodPrice,
    PricingAuditLog,
    PricingPeriod,
    Side,
    SidePrice,
)


class MonthlyPricingModelTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.actor = get_user_model().objects.create_user(
            username='pricing-admin',
            password='test-only-password',
        )

        cls.current = PricingPeriod.objects.create(
            jalali_year=1405,
            jalali_month=9,
        )

        cls.following = PricingPeriod.objects.create(
            jalali_year=1405,
            jalali_month=10,
        )

        cls.food = Food.objects.create(
            name='Test food',
            price=150000,
            container_price=10000,
        )

        cls.side = Side.objects.create(
            name='Test side',
            price=15000,
        )

        cls.drink = Drink.objects.create(
            name='Test drink',
            price=20000,
        )

    def assert_constraint_rejected(self, operation):
        with self.assertRaises(IntegrityError), transaction.atomic():
            operation()

    def test_valid_pricing_period(self):
        self.assertEqual(str(self.current), '1405/09')
        self.assertFalse(self.current.is_locked)
        self.assertIsNone(self.current.locked_at)
        self.assertIsNone(self.current.locked_by_id)

    def test_duplicate_period_rejected(self):
        self.assert_constraint_rejected(
            lambda: PricingPeriod.objects.create(
                jalali_year=1405,
                jalali_month=9,
            )
        )

    def test_invalid_month_rejected(self):
        for month in (0, 13):
            with self.subTest(month=month):
                self.assert_constraint_rejected(
                    lambda month=month: PricingPeriod.objects.create(
                        jalali_year=1405,
                        jalali_month=month,
                    )
                )

    def test_invalid_year_rejected(self):
        for year in (0, 9378):
            with self.subTest(year=year):
                self.assert_constraint_rejected(
                    lambda year=year: PricingPeriod.objects.create(
                        jalali_year=year,
                        jalali_month=1,
                    )
                )

    def test_negative_prices_rejected(self):
        cases = (
            (
                FoodPrice,
                {
                    'food': self.food,
                    'price': -1,
                    'container_price': 10000,
                },
            ),
            (
                FoodPrice,
                {
                    'food': self.food,
                    'price': 150000,
                    'container_price': -1,
                },
            ),
            (
                SidePrice,
                {'side': self.side, 'price': -1},
            ),
            (
                DrinkPrice,
                {'drink': self.drink, 'price': -1},
            ),
        )

        for model, values in cases:
            with self.subTest(model=model.__name__, values=values):
                self.assert_constraint_rejected(
                    lambda model=model, values=values: model.objects.create(
                        period=self.current,
                        **values,
                    )
                )

    def test_food_total_includes_container(self):
        item = FoodPrice.objects.create(
            period=self.current,
            food=self.food,
            price=150000,
            container_price=10000,
        )

        item.refresh_from_db()

        self.assertEqual(item.total_price, 160000)

        item.price = 170000
        item.container_price = 12000
        item.save()

        item.refresh_from_db()

        self.assertEqual(item.total_price, 182000)

    def test_food_prices_are_independent_between_months(self):
        current = FoodPrice.objects.create(
            period=self.current,
            food=self.food,
            price=150000,
            container_price=10000,
        )

        following = FoodPrice.objects.create(
            period=self.following,
            food=self.food,
            price=170000,
            container_price=12000,
        )

        following.price = 190000
        following.save()

        current.refresh_from_db()
        following.refresh_from_db()

        self.assertEqual(current.total_price, 160000)
        self.assertEqual(following.total_price, 202000)

    def test_side_prices_are_independent_between_months(self):
        current = SidePrice.objects.create(
            period=self.current,
            side=self.side,
            price=15000,
        )

        following = SidePrice.objects.create(
            period=self.following,
            side=self.side,
            price=18000,
        )

        following.price = 20000
        following.save()

        current.refresh_from_db()

        self.assertEqual(current.price, 15000)

    def test_drink_prices_are_independent_between_months(self):
        current = DrinkPrice.objects.create(
            period=self.current,
            drink=self.drink,
            price=20000,
        )

        following = DrinkPrice.objects.create(
            period=self.following,
            drink=self.drink,
            price=25000,
        )

        following.price = 30000
        following.save()

        current.refresh_from_db()

        self.assertEqual(current.price, 20000)

    def test_duplicate_product_prices_rejected(self):
        cases = (
            (
                FoodPrice,
                {
                    'food': self.food,
                    'price': 150000,
                    'container_price': 10000,
                },
            ),
            (
                SidePrice,
                {'side': self.side, 'price': 15000},
            ),
            (
                DrinkPrice,
                {'drink': self.drink, 'price': 20000},
            ),
        )

        for model, values in cases:
            with self.subTest(model=model.__name__):
                model.objects.create(
                    period=self.current,
                    **values,
                )

                self.assert_constraint_rejected(
                    lambda model=model, values=values: model.objects.create(
                        period=self.current,
                        **values,
                    )
                )

    def test_invalid_lock_metadata_rejected(self):
        cases = (
            {'is_locked': True},
            {
                'is_locked': True,
                'locked_at': timezone.now(),
            },
            {
                'is_locked': True,
                'locked_by': self.actor,
            },
            {
                'is_locked': False,
                'locked_at': timezone.now(),
                'locked_by': self.actor,
            },
        )

        for values in cases:
            with self.subTest(values=values):
                self.assert_constraint_rejected(
                    lambda values=values: PricingPeriod.objects.create(
                        jalali_year=1405,
                        jalali_month=11,
                        **values,
                    )
                )

    def test_valid_lock_metadata(self):
        self.current.is_locked = True
        self.current.locked_at = timezone.now()
        self.current.locked_by = self.actor
        self.current.save()

        self.current.refresh_from_db()

        self.assertTrue(self.current.is_locked)
        self.assertIsNotNone(self.current.locked_at)
        self.assertEqual(
            self.current.locked_by_id,
            self.actor.pk,
        )

    def test_period_with_price_cannot_be_deleted(self):
        FoodPrice.objects.create(
            period=self.current,
            food=self.food,
            price=150000,
            container_price=10000,
        )

        with self.assertRaises(ProtectedError):
            self.current.delete()

    def test_products_with_monthly_prices_cannot_be_deleted(self):
        FoodPrice.objects.create(
            period=self.current,
            food=self.food,
            price=150000,
            container_price=10000,
        )

        SidePrice.objects.create(
            period=self.current,
            side=self.side,
            price=15000,
        )

        DrinkPrice.objects.create(
            period=self.current,
            drink=self.drink,
            price=20000,
        )

        for product in (self.food, self.side, self.drink):
            with self.subTest(product=product.pk), self.assertRaises(ProtectedError):
                product.delete()

    def test_pricing_audit_record(self):
        entry = PricingAuditLog.objects.create(
            period=self.current,
            actor=self.actor,
            action=PricingAuditLog.Action.UPDATE,
            before={'price': 150000},
            after={'price': 170000},
            reason='Monthly price adjustment',
        )

        entry.refresh_from_db()

        self.assertEqual(entry.period_id, self.current.pk)
        self.assertEqual(entry.actor_id, self.actor.pk)
        self.assertEqual(entry.before, {'price': 150000})
        self.assertEqual(entry.after, {'price': 170000})

    def test_invalid_audit_action_rejected(self):
        self.assert_constraint_rejected(
            lambda: PricingAuditLog.objects.create(
                period=self.current,
                actor=self.actor,
                action='invalid',
            )
        )

    def test_independent_pricing_permissions_exist(self):
        expected = {
            'view_monthly_pricing',
            'manage_monthly_pricing',
            'lock_monthly_pricing',
        }

        actual = set(
            Permission.objects.filter(
                content_type__app_label='food',
                content_type__model='pricingperiod',
                codename__in=expected,
            ).values_list('codename', flat=True)
        )

        self.assertEqual(actual, expected)

    def test_catalog_price_changes_do_not_affect_monthly_prices(self):
        food_price = FoodPrice.objects.create(
            period=self.current,
            food=self.food,
            price=150000,
            container_price=10000,
        )

        side_price = SidePrice.objects.create(
            period=self.current,
            side=self.side,
            price=15000,
        )

        drink_price = DrinkPrice.objects.create(
            period=self.current,
            drink=self.drink,
            price=20000,
        )

        Food.objects.filter(pk=self.food.pk).update(
            price=210000,
            container_price=20000,
        )

        Side.objects.filter(pk=self.side.pk).update(
            price=35000,
        )

        Drink.objects.filter(pk=self.drink.pk).update(
            price=40000,
        )

        self.food.refresh_from_db()
        self.side.refresh_from_db()
        self.drink.refresh_from_db()

        food_price.refresh_from_db()
        side_price.refresh_from_db()
        drink_price.refresh_from_db()

        self.assertEqual(self.food.total_price, 230000)
        self.assertEqual(self.side.price, 35000)
        self.assertEqual(self.drink.price, 40000)

        self.assertEqual(food_price.total_price, 160000)
        self.assertEqual(side_price.price, 15000)
        self.assertEqual(drink_price.price, 20000)

    def test_zero_prices_are_valid(self):
        food = FoodPrice.objects.create(
            period=self.current,
            food=self.food,
            price=0,
            container_price=0,
        )

        side = SidePrice.objects.create(
            period=self.current,
            side=self.side,
            price=0,
        )

        drink = DrinkPrice.objects.create(
            period=self.current,
            drink=self.drink,
            price=0,
        )

        food.refresh_from_db()

        self.assertEqual(food.total_price, 0)
        self.assertEqual(side.price, 0)
        self.assertEqual(drink.price, 0)

    def test_monthly_prices_do_not_modify_catalog(self):
        FoodPrice.objects.create(
            period=self.following,
            food=self.food,
            price=250000,
            container_price=30000,
        )

        SidePrice.objects.create(
            period=self.following,
            side=self.side,
            price=35000,
        )

        DrinkPrice.objects.create(
            period=self.following,
            drink=self.drink,
            price=40000,
        )

        self.food.refresh_from_db()
        self.side.refresh_from_db()
        self.drink.refresh_from_db()

        self.assertEqual(self.food.total_price, 160000)
        self.assertEqual(self.side.price, 15000)
        self.assertEqual(self.drink.price, 20000)
