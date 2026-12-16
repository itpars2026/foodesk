from django.contrib.auth import get_user_model
from django.db import IntegrityError, connection, transaction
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


class MonthlyPricingGuardTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.actor = get_user_model().objects.create_user(
            username='pricing-guard-admin',
            password='test-password',
            is_superuser=True,
            is_staff=True,
            must_change_password=False,
        )

        cls.period = PricingPeriod.objects.create(
            jalali_year=1405,
            jalali_month=9,
        )

        cls.draft = PricingPeriod.objects.create(
            jalali_year=1405,
            jalali_month=10,
        )

        cls.food = Food.objects.create(
            name='Guard food',
            price=150000,
            container_price=10000,
        )

        cls.side = Side.objects.create(
            name='Guard side',
            price=15000,
        )

        cls.drink = Drink.objects.create(
            name='Guard drink',
            price=20000,
        )

        cls.food_price = FoodPrice.objects.create(
            period=cls.period,
            food=cls.food,
            price=150000,
            container_price=10000,
        )

        cls.side_price = SidePrice.objects.create(
            period=cls.period,
            side=cls.side,
            price=15000,
        )

        cls.drink_price = DrinkPrice.objects.create(
            period=cls.period,
            drink=cls.drink,
            price=20000,
        )

        cls.period.is_locked = True
        cls.period.locked_at = timezone.now()
        cls.period.locked_by = cls.actor
        cls.period.save()

        cls.audit = PricingAuditLog.objects.create(
            period=cls.period,
            actor=cls.actor,
            action=PricingAuditLog.Action.LOCK,
            before={'is_locked': False},
            after={'is_locked': True},
        )

    def assert_rejected(self, operation):
        with self.assertRaises(IntegrityError), transaction.atomic():
            operation()

    def test_locked_food_update_rejected(self):
        self.assert_rejected(
            lambda: FoodPrice.objects.filter(
                pk=self.food_price.pk,
            ).update(price=200000)
        )

        self.food_price.refresh_from_db()
        self.assertEqual(self.food_price.total_price, 160000)

    def test_locked_container_update_rejected(self):
        self.assert_rejected(
            lambda: FoodPrice.objects.filter(
                pk=self.food_price.pk,
            ).update(container_price=30000)
        )

    def test_locked_side_update_rejected(self):
        self.assert_rejected(
            lambda: SidePrice.objects.filter(
                pk=self.side_price.pk,
            ).update(price=25000)
        )

    def test_locked_drink_update_rejected(self):
        self.assert_rejected(
            lambda: DrinkPrice.objects.filter(
                pk=self.drink_price.pk,
            ).update(price=30000)
        )

    def test_locked_price_model_save_rejected(self):
        self.food_price.price = 200000
        self.assert_rejected(self.food_price.save)

    def test_locked_price_bulk_update_rejected(self):
        self.side_price.price = 30000

        self.assert_rejected(
            lambda: SidePrice.objects.bulk_update(
                [self.side_price],
                ['price'],
            )
        )

    def test_locked_food_insert_rejected(self):
        other = Food.objects.create(
            name='New guard food',
            price=100000,
            container_price=10000,
        )

        self.assert_rejected(
            lambda: FoodPrice.objects.create(
                period=self.period,
                food=other,
                price=100000,
                container_price=10000,
            )
        )

    def test_locked_side_insert_rejected(self):
        other = Side.objects.create(
            name='New guard side',
            price=10000,
        )

        self.assert_rejected(
            lambda: SidePrice.objects.create(
                period=self.period,
                side=other,
                price=10000,
            )
        )

    def test_locked_drink_insert_rejected(self):
        other = Drink.objects.create(
            name='New guard drink',
            price=10000,
        )

        self.assert_rejected(
            lambda: DrinkPrice.objects.create(
                period=self.period,
                drink=other,
                price=10000,
            )
        )

    def test_locked_price_deletion_rejected(self):
        for item in (
            self.food_price,
            self.side_price,
            self.drink_price,
        ):
            with self.subTest(model=type(item).__name__):
                self.assert_rejected(item.delete)

    def test_move_price_out_of_locked_period_rejected(self):
        self.assert_rejected(
            lambda: FoodPrice.objects.filter(
                pk=self.food_price.pk,
            ).update(period=self.draft)
        )

    def test_move_price_into_locked_period_rejected(self):
        other = Food.objects.create(
            name='Movable guard food',
            price=100000,
            container_price=10000,
        )

        item = FoodPrice.objects.create(
            period=self.draft,
            food=other,
            price=100000,
            container_price=10000,
        )

        self.assert_rejected(
            lambda: FoodPrice.objects.filter(
                pk=item.pk,
            ).update(period=self.period)
        )

    def test_period_year_is_immutable(self):
        self.assert_rejected(
            lambda: PricingPeriod.objects.filter(
                pk=self.draft.pk,
            ).update(jalali_year=1406)
        )

    def test_period_month_is_immutable(self):
        self.assert_rejected(
            lambda: PricingPeriod.objects.filter(
                pk=self.draft.pk,
            ).update(jalali_month=11)
        )

    def test_locked_empty_period_cannot_be_deleted(self):
        period = PricingPeriod.objects.create(
            jalali_year=1405,
            jalali_month=11,
            is_locked=True,
            locked_at=timezone.now(),
            locked_by=self.actor,
        )

        self.assert_rejected(period.delete)

    def test_audit_update_rejected(self):
        self.assert_rejected(
            lambda: PricingAuditLog.objects.filter(
                pk=self.audit.pk,
            ).update(reason='Modified')
        )

    def test_audit_delete_rejected(self):
        self.assert_rejected(self.audit.delete)

    def test_direct_sql_price_update_rejected(self):
        with self.assertRaises(IntegrityError), transaction.atomic(), connection.cursor() as cursor:
            cursor.execute(
                'UPDATE food_foodprice SET price = %s WHERE id = %s',
                [200000, self.food_price.pk],
            )

    def test_draft_price_operations_are_allowed(self):
        item = FoodPrice.objects.create(
            period=self.draft,
            food=self.food,
            price=170000,
            container_price=12000,
        )

        item.price = 180000
        item.save()
        item.refresh_from_db()

        self.assertEqual(item.total_price, 192000)

        item.delete()

        self.assertFalse(self.draft.food_prices.exists())

    def test_catalog_prices_remain_editable(self):
        Food.objects.filter(pk=self.food.pk).update(
            price=250000,
            container_price=20000,
        )

        Side.objects.filter(pk=self.side.pk).update(price=30000)
        Drink.objects.filter(pk=self.drink.pk).update(price=40000)

        self.food.refresh_from_db()
        self.side.refresh_from_db()
        self.drink.refresh_from_db()

        self.food_price.refresh_from_db()
        self.side_price.refresh_from_db()
        self.drink_price.refresh_from_db()

        self.assertEqual(self.food.total_price, 270000)
        self.assertEqual(self.side.price, 30000)
        self.assertEqual(self.drink.price, 40000)

        self.assertEqual(self.food_price.total_price, 160000)
        self.assertEqual(self.side_price.price, 15000)
        self.assertEqual(self.drink_price.price, 20000)
