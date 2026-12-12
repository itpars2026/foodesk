from rest_framework.exceptions import PermissionDenied, ValidationError

from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group, Permission
from django.db import connection, transaction
from django.test import TestCase, TransactionTestCase
from django.test.utils import CaptureQueriesContext
from django.utils import timezone

from datetime import date, timedelta

from common.jalali import parse_jalali_date
from food.models import (
    Drink,
    DrinkPrice,
    Food,
    FoodPrice,
    Menu,
    MenuCategory,
    PricingAuditLog,
    PricingPeriod,
    Reservation,
    ReservationItem,
    Side,
    SidePrice,
)
from food.services.monthly_pricing import MAX_PRICE, MonthlyPricingService
from food.services.pricing import ReservationPricing


def use_legacy_pricing_contract():
    """Use the historical reservation contract inside a test transaction."""
    from importlib import import_module

    if not connection.in_atomic_block:
        raise AssertionError('Legacy contract requires an atomic test')

    if not any(getattr(block, '_from_testcase', False) for block in connection.atomic_blocks):
        raise AssertionError('Legacy contract requires Django TestCase')

    migration = import_module('food.migrations.0030_enforce_locked_pricing_period')

    with connection.cursor() as cursor:
        cursor.execute(migration.REVERSE_SQL)


class MonthlyPricingServiceTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        user_model = get_user_model()

        cls.admin = user_model.objects.create_user(
            username='pricing-superadmin',
            password='test-password',
            is_superuser=True,
            is_staff=True,
            must_change_password=False,
        )

        cls.manager = user_model.objects.create_user(
            username='pricing-manager',
            password='test-password',
            must_change_password=False,
        )

        cls.employee = user_model.objects.create_user(
            username='pricing-employee',
            password='test-password',
            must_change_password=False,
        )

        cls.group = Group.objects.create(name='Monthly pricing managers')

        cls.group.permissions.add(
            *Permission.objects.filter(
                content_type__app_label='food',
                codename__in=(
                    'manage_monthly_pricing',
                    'lock_monthly_pricing',
                    'view_monthly_pricing',
                ),
            )
        )

        cls.manager.groups.add(cls.group)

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

        cls.category = MenuCategory.objects.create(
            name='Test category',
            slug='test-category',
        )

    def create_period(self, year=1405, month=9):
        return MonthlyPricingService.create_period(
            year=year,
            month=month,
            actor=self.manager,
        )

    def copy_catalog(self, period):
        return MonthlyPricingService.copy_catalog(
            period_id=period.pk,
            actor=self.manager,
        )

    def lock_period(self, period):
        return MonthlyPricingService.lock_period(
            period_id=period.pk,
            actor=self.manager,
        )

    def unlock_period(self, period, actor=None, reason='Correction'):
        return MonthlyPricingService.unlock_period(
            period_id=period.pk,
            actor=actor or self.admin,
            reason=reason,
        )

    def set_food_price(self, period, price=180000, container_price=12000):
        return MonthlyPricingService.set_prices(
            period_id=period.pk,
            actor=self.manager,
            foods=[
                {
                    'food_id': self.food.pk,
                    'price': price,
                    'container_price': container_price,
                }
            ],
        )

    def create_menu(self, day='1405/09/20', food=None):
        return Menu.objects.create(
            date=parse_jalali_date(day),
            food=food or self.food,
            category=self.category,
        )

    def create_reservation(self, status=Reservation.Status.RESERVED):
        with transaction.atomic():
            menu = self.create_menu()

            reservation = Reservation.objects.create(
                user=self.employee,
                menu=menu,
                status=status,
            )

            ReservationItem.objects.create(
                reservation=reservation,
                food_price=menu.food.total_price,
                is_cancelled=status == Reservation.Status.CANCELLED,
            )

        return reservation

    def test_create_period_and_audit(self):
        period = self.create_period()

        self.assertFalse(period.is_locked)

        log = period.audit_logs.get()

        self.assertEqual(log.action, PricingAuditLog.Action.CREATE)
        self.assertEqual(log.actor_id, self.manager.pk)
        self.assertEqual(log.before, {})
        self.assertEqual(log.after['jalali_month'], 9)

    def test_duplicate_period_rejected(self):
        self.create_period()

        with self.assertRaises(ValidationError):
            self.create_period()

        self.assertEqual(PricingPeriod.objects.count(), 1)

    def test_invalid_period_rejected(self):
        for year, month in (
            (1405, 0),
            (1405, 13),
            (0, 9),
            (1405, True),
            ('1405', 9),
        ):
            with self.subTest(year=year, month=month), self.assertRaises(ValidationError):
                self.create_period(year, month)

        self.assertFalse(PricingPeriod.objects.exists())

    def test_employee_cannot_create_period(self):
        with self.assertRaises(PermissionDenied):
            MonthlyPricingService.create_period(
                year=1405,
                month=9,
                actor=self.employee,
            )

    def test_inactive_manager_denied(self):
        self.manager.is_active = False

        with self.assertRaises(PermissionDenied):
            self.create_period()

    def test_initial_password_blocks_management(self):
        self.manager.must_change_password = True

        with self.assertRaises(PermissionDenied):
            self.create_period()

    def test_catalog_copy_includes_every_product_type(self):
        period = self.create_period()

        self.copy_catalog(period)

        food = period.food_prices.get()
        side = period.side_prices.get()
        drink = period.drink_prices.get()

        self.assertEqual(food.total_price, 160000)
        self.assertEqual(side.price, 15000)
        self.assertEqual(drink.price, 20000)

        log = period.audit_logs.get(
            action=PricingAuditLog.Action.COPY,
        )

        self.assertEqual(log.reason, 'catalog')

    def test_catalog_copy_does_not_overwrite_existing_prices(self):
        period = self.create_period()

        self.set_food_price(period)

        with self.assertRaises(ValidationError):
            self.copy_catalog(period)

        self.assertEqual(
            period.food_prices.get().total_price,
            192000,
        )

        self.assertFalse(period.side_prices.exists())

    def test_set_prices_updates_all_product_types(self):
        period = self.create_period()

        MonthlyPricingService.set_prices(
            period_id=period.pk,
            actor=self.manager,
            foods=[
                {
                    'food_id': self.food.pk,
                    'price': 180000,
                    'container_price': 12000,
                }
            ],
            sides=[{'side_id': self.side.pk, 'price': 18000}],
            drinks=[{'drink_id': self.drink.pk, 'price': 25000}],
        )

        self.assertEqual(period.food_prices.get().total_price, 192000)
        self.assertEqual(period.side_prices.get().price, 18000)
        self.assertEqual(period.drink_prices.get().price, 25000)

        self.food.refresh_from_db()
        self.side.refresh_from_db()
        self.drink.refresh_from_db()

        self.assertEqual(self.food.total_price, 160000)
        self.assertEqual(self.side.price, 15000)
        self.assertEqual(self.drink.price, 20000)

    def test_invalid_prices_rejected(self):
        period = self.create_period()

        for price in (-1, 1.5, True, '1000', MAX_PRICE + 1):
            with self.subTest(price=price), self.assertRaises(ValidationError):
                self.set_food_price(period, price=price)

        self.assertFalse(period.food_prices.exists())

    def test_combined_food_price_overflow_rejected(self):
        period = self.create_period()

        with self.assertRaises(ValidationError):
            self.set_food_price(
                period,
                price=MAX_PRICE,
                container_price=1,
            )

    def test_zero_prices_are_accepted(self):
        period = self.create_period()

        self.set_food_price(
            period,
            price=0,
            container_price=0,
        )

        self.assertEqual(period.food_prices.get().total_price, 0)

    def test_unknown_product_rejected(self):
        period = self.create_period()

        with self.assertRaises(ValidationError):
            MonthlyPricingService.set_prices(
                period_id=period.pk,
                actor=self.manager,
                sides=[
                    {
                        'side_id': self.side.pk + 10000,
                        'price': 1000,
                    }
                ],
            )

    def test_duplicate_product_rejected(self):
        period = self.create_period()

        with self.assertRaises(ValidationError):
            MonthlyPricingService.set_prices(
                period_id=period.pk,
                actor=self.manager,
                sides=[
                    {'side_id': self.side.pk, 'price': 1000},
                    {'side_id': self.side.pk, 'price': 2000},
                ],
            )

        self.assertFalse(period.side_prices.exists())

    def test_invalid_batch_does_not_partially_update_prices(self):
        period = self.create_period()

        self.copy_catalog(period)

        before = MonthlyPricingService.snapshot(period)

        logs_before = period.audit_logs.count()

        with self.assertRaises(ValidationError):
            MonthlyPricingService.set_prices(
                period_id=period.pk,
                actor=self.manager,
                foods=[
                    {
                        'food_id': self.food.pk,
                        'price': 300000,
                        'container_price': 10000,
                    }
                ],
                drinks=[
                    {
                        'drink_id': self.drink.pk,
                        'price': -1,
                    }
                ],
            )

        self.assertEqual(
            MonthlyPricingService.snapshot(period),
            before,
        )

        self.assertEqual(period.audit_logs.count(), logs_before)

    def test_locked_period_rejects_price_changes(self):
        period = self.create_period()

        self.copy_catalog(period)
        self.lock_period(period)

        with self.assertRaises(ValidationError):
            self.set_food_price(period)

    def test_superadmin_cannot_edit_locked_period_directly(self):
        period = self.create_period()

        self.copy_catalog(period)
        self.lock_period(period)

        with self.assertRaises(ValidationError):
            MonthlyPricingService.set_prices(
                period_id=period.pk,
                actor=self.admin,
                sides=[
                    {
                        'side_id': self.side.pk,
                        'price': 25000,
                    }
                ],
            )

    def test_empty_period_cannot_be_locked(self):
        period = self.create_period()

        with self.assertRaises(ValidationError):
            self.lock_period(period)

        period.refresh_from_db()

        self.assertFalse(period.is_locked)

    def test_menu_without_monthly_price_prevents_lock(self):
        period = self.create_period()

        self.copy_catalog(period)

        other_food = Food.objects.create(
            name='Unpriced food',
            price=100000,
            container_price=10000,
        )

        self.create_menu(food=other_food)

        with self.assertRaises(ValidationError):
            self.lock_period(period)

    def test_lock_records_actor_time_and_audit(self):
        period = self.create_period()

        self.copy_catalog(period)
        self.lock_period(period)

        period.refresh_from_db()

        self.assertTrue(period.is_locked)
        self.assertIsNotNone(period.locked_at)
        self.assertEqual(period.locked_by_id, self.manager.pk)

        log = period.audit_logs.get(
            action=PricingAuditLog.Action.LOCK,
        )

        self.assertFalse(log.before['is_locked'])
        self.assertTrue(log.after['is_locked'])

    def test_repeated_lock_does_not_create_duplicate_audit(self):
        period = self.create_period()

        self.copy_catalog(period)
        self.lock_period(period)

        before = period.audit_logs.count()

        self.lock_period(period)

        self.assertEqual(period.audit_logs.count(), before)

    def test_employee_cannot_lock_period(self):
        period = self.create_period()

        self.copy_catalog(period)

        with self.assertRaises(PermissionDenied):
            MonthlyPricingService.lock_period(
                period_id=period.pk,
                actor=self.employee,
            )

    def test_manager_cannot_unlock_period(self):
        period = self.create_period()

        self.copy_catalog(period)
        self.lock_period(period)

        with self.assertRaises(PermissionDenied):
            self.unlock_period(period, actor=self.manager)

    def test_superadmin_unlock_requires_reason(self):
        period = self.create_period()

        self.copy_catalog(period)
        self.lock_period(period)

        with self.assertRaises(ValidationError):
            self.unlock_period(period, reason='   ')

    def test_superadmin_can_unlock_unused_period(self):
        period = self.create_period()

        self.copy_catalog(period)
        self.lock_period(period)

        self.unlock_period(period)

        period.refresh_from_db()

        self.assertFalse(period.is_locked)
        self.assertIsNone(period.locked_at)
        self.assertIsNone(period.locked_by_id)

        log = period.audit_logs.get(
            action=PricingAuditLog.Action.UNLOCK,
        )

        self.assertEqual(log.actor_id, self.admin.pk)
        self.assertEqual(log.reason, 'Correction')

        self.set_food_price(period)

        self.assertEqual(period.food_prices.get().total_price, 192000)

    def test_active_reservation_prevents_unlock(self):
        period = self.create_period()

        self.copy_catalog(period)
        self.lock_period(period)

        self.create_reservation()

        with self.assertRaises(ValidationError):
            self.unlock_period(period)

        period.refresh_from_db()

        self.assertTrue(period.is_locked)

    def test_cancelled_reservation_also_prevents_unlock(self):
        period = self.create_period()

        self.copy_catalog(period)
        self.lock_period(period)

        self.create_reservation(
            status=Reservation.Status.CANCELLED,
        )

        with self.assertRaises(ValidationError):
            self.unlock_period(period)

    def test_existing_reservation_prevents_draft_price_changes(self):
        use_legacy_pricing_contract()

        period = self.create_period()

        self.copy_catalog(period)

        self.create_reservation()

        with self.assertRaises(ValidationError):
            self.set_food_price(period)

    def test_reservation_in_other_month_does_not_block_unlock(self):
        period = self.create_period(month=10)

        self.copy_catalog(period)
        self.lock_period(period)

        reservation_period = self.create_period(month=9)

        self.copy_catalog(reservation_period)
        self.lock_period(reservation_period)

        self.create_reservation()

        self.unlock_period(period)

        period.refresh_from_db()

        self.assertFalse(period.is_locked)

    def test_copy_previous_locked_month(self):
        source = self.create_period()

        self.copy_catalog(source)
        self.lock_period(source)

        target = self.create_period(month=10)

        MonthlyPricingService.copy_previous_month(
            period_id=target.pk,
            actor=self.manager,
        )

        self.assertEqual(target.food_prices.get().total_price, 160000)
        self.assertEqual(target.side_prices.get().price, 15000)
        self.assertEqual(target.drink_prices.get().price, 20000)

        self.set_food_price(target)

        self.assertEqual(source.food_prices.get().total_price, 160000)
        self.assertEqual(target.food_prices.get().total_price, 192000)

    def test_copy_previous_month_handles_year_boundary(self):
        source = self.create_period(year=1405, month=12)

        self.copy_catalog(source)
        self.lock_period(source)

        target = self.create_period(year=1406, month=1)

        MonthlyPricingService.copy_previous_month(
            period_id=target.pk,
            actor=self.manager,
        )

        self.assertEqual(target.food_prices.get().total_price, 160000)

    def test_copy_unlocked_previous_month_rejected(self):
        source = self.create_period()

        self.copy_catalog(source)

        target = self.create_period(month=10)

        with self.assertRaises(ValidationError):
            MonthlyPricingService.copy_previous_month(
                period_id=target.pk,
                actor=self.manager,
            )

    def test_copy_missing_previous_month_rejected(self):
        target = self.create_period(month=10)

        with self.assertRaises(ValidationError):
            MonthlyPricingService.copy_previous_month(
                period_id=target.pk,
                actor=self.manager,
            )

    def test_noop_update_does_not_create_duplicate_audit(self):
        period = self.create_period()

        self.set_food_price(period)

        before = period.audit_logs.count()

        self.set_food_price(period)

        self.assertEqual(period.audit_logs.count(), before)

    def test_monthly_prices_remain_independent_of_catalog(self):
        period = self.create_period()

        self.copy_catalog(period)
        self.lock_period(period)

        Food.objects.filter(pk=self.food.pk).update(
            price=300000,
            container_price=20000,
        )

        Side.objects.filter(pk=self.side.pk).update(price=40000)
        Drink.objects.filter(pk=self.drink.pk).update(price=50000)

        self.assertEqual(
            FoodPrice.objects.get(period=period).total_price,
            160000,
        )
        self.assertEqual(
            SidePrice.objects.get(period=period).price,
            15000,
        )
        self.assertEqual(
            DrinkPrice.objects.get(period=period).price,
            20000,
        )

    def test_create_period_for_month_with_reservations_rejected(self):
        use_legacy_pricing_contract()

        self.create_reservation()

        with self.assertRaises(ValidationError):
            self.create_period()

        self.assertFalse(PricingPeriod.objects.exists())


class MonthlyPricingBulkPersistenceTests(TestCase):
    def setUp(self):
        self.actor = get_user_model().objects.create_user(
            username='bulk-pricing-admin',
            password='test-only-password',
            is_superuser=True,
            is_staff=True,
            must_change_password=False,
        )

        self.period = MonthlyPricingService.create_period(
            year=1405,
            month=10,
            actor=self.actor,
        )

        self.foods = [
            Food.objects.create(
                name=f'Bulk pricing food {index}',
                price=100000,
                container_price=10000,
            )
            for index in range(10)
        ]

    def test_bulk_food_upsert_uses_single_insert_statement(self):
        rows = [
            {
                'food_id': food.pk,
                'price': 150000,
                'container_price': 20000,
            }
            for food in self.foods
        ]

        with CaptureQueriesContext(connection) as captured:
            MonthlyPricingService.set_prices(
                period_id=self.period.pk,
                actor=self.actor,
                foods=rows,
            )

        writes = [query['sql'] for query in captured.captured_queries if 'INSERT INTO "food_foodprice"' in query['sql']]

        self.assertEqual(len(writes), 1)
        self.assertIn('ON CONFLICT', writes[0])

        prices = FoodPrice.objects.filter(period=self.period)

        self.assertEqual(prices.count(), 10)

        self.assertEqual(
            set(prices.values_list('total_price', flat=True)),
            {170000},
        )

        self.assertEqual(
            PricingAuditLog.objects.filter(
                period=self.period,
                action=PricingAuditLog.Action.UPDATE,
            ).count(),
            1,
        )

    def test_bulk_upsert_preserves_identity_timestamps_and_audit(self):
        food = self.foods[0]

        initial = {
            'food_id': food.pk,
            'price': 100000,
            'container_price': 10000,
        }

        MonthlyPricingService.set_prices(
            period_id=self.period.pk,
            actor=self.actor,
            foods=[initial],
        )

        item = FoodPrice.objects.get(
            period=self.period,
            food=food,
        )

        original_pk = item.pk

        old_timestamp = timezone.now() - timedelta(days=1)

        FoodPrice.objects.filter(pk=item.pk).update(
            datetime_created=old_timestamp,
            datetime_modified=old_timestamp,
        )

        item.refresh_from_db()

        original_created = item.datetime_created
        original_modified = item.datetime_modified

        updated = {
            'food_id': food.pk,
            'price': 180000,
            'container_price': 20000,
        }

        new_item = {
            'food_id': self.foods[1].pk,
            'price': 120000,
            'container_price': 10000,
        }

        MonthlyPricingService.set_prices(
            period_id=self.period.pk,
            actor=self.actor,
            foods=[updated, new_item],
        )

        item.refresh_from_db()

        self.assertEqual(item.pk, original_pk)
        self.assertEqual(item.datetime_created, original_created)
        self.assertGreater(item.datetime_modified, original_modified)
        self.assertEqual(item.total_price, 200000)

        self.assertEqual(
            FoodPrice.objects.filter(
                period=self.period,
            ).count(),
            2,
        )

        audit = PricingAuditLog.objects.filter(
            period=self.period,
            action=PricingAuditLog.Action.UPDATE,
        ).latest('pk')

        self.assertIn(initial, audit.before['foods'])
        self.assertIn(updated, audit.after['foods'])
        self.assertIn(new_item, audit.after['foods'])

        audit_count = PricingAuditLog.objects.filter(
            period=self.period,
        ).count()

        MonthlyPricingService.set_prices(
            period_id=self.period.pk,
            actor=self.actor,
            foods=[updated, new_item],
        )

        self.assertEqual(
            PricingAuditLog.objects.filter(
                period=self.period,
            ).count(),
            audit_count,
        )


class MonthlyReservationPricingTests(TestCase):
    def setUp(self):
        self.actor = get_user_model().objects.create_user(
            username='reservation-pricing-admin',
            password='test-only-password',
            is_superuser=True,
            is_staff=True,
            must_change_password=False,
        )

        self.food = Food.objects.create(
            name='Monthly reservation food',
            price=100000,
            container_price=10000,
        )

        self.side = Side.objects.create(
            name='Monthly reservation side',
            price=10000,
        )

        self.drink = Drink.objects.create(
            name='Monthly reservation drink',
            price=5000,
        )

        self.category = MenuCategory.objects.create(
            name='Monthly reservation category',
            slug='monthly-reservation-category',
        )

        self.azar_menu = Menu.objects.create(
            date=date(2026, 12, 21),
            food=self.food,
            category=self.category,
        )

        self.dey_menu = Menu.objects.create(
            date=date(2026, 12, 22),
            food=self.food,
            category=self.category,
        )

        self.azar = self.create_period(
            month=9,
            food_price=150000,
            container_price=10000,
            side_price=20000,
            drink_price=10000,
        )

        self.dey = self.create_period(
            month=10,
            food_price=180000,
            container_price=15000,
            side_price=25000,
            drink_price=12000,
        )

    def create_period(
        self,
        *,
        month,
        food_price,
        container_price,
        side_price,
        drink_price,
        locked=True,
    ):
        period = MonthlyPricingService.create_period(
            year=1405,
            month=month,
            actor=self.actor,
        )

        MonthlyPricingService.set_prices(
            period_id=period.pk,
            actor=self.actor,
            foods=[
                {
                    'food_id': self.food.pk,
                    'price': food_price,
                    'container_price': container_price,
                },
            ],
            sides=[
                {
                    'side_id': self.side.pk,
                    'price': side_price,
                },
            ],
            drinks=[
                {
                    'drink_id': self.drink.pk,
                    'price': drink_price,
                },
            ],
        )

        if locked:
            period = MonthlyPricingService.lock_period(
                period_id=period.pk,
                actor=self.actor,
            )

        return period

    def resolve(self, menu, *, side=True, drink=True):
        with transaction.atomic():
            periods = ReservationPricing.lock_periods([menu])

            return ReservationPricing.monthly(
                menu,
                periods[menu.date],
                self.side if side else None,
                self.drink if drink else None,
                side_selections=[(self.side, 1)] if side else [],
                drink_selections=[(self.drink, 1)] if drink else [],
            )

    def test_service_month_prices_are_independent(self):
        azar_prices, _, _ = self.resolve(self.azar_menu)
        dey_prices, _, _ = self.resolve(self.dey_menu)

        self.assertEqual(
            azar_prices,
            {
                'food_price': 160000,
                'side_price': 20000,
                'drink_price': 10000,
            },
        )

        self.assertEqual(
            dey_prices,
            {
                'food_price': 195000,
                'side_price': 25000,
                'drink_price': 12000,
            },
        )

        with transaction.atomic():
            periods = ReservationPricing.lock_periods(
                [self.dey_menu, self.azar_menu],
            )

            self.assertEqual(
                periods[self.azar_menu.date].pk,
                self.azar.pk,
            )

            self.assertEqual(
                periods[self.dey_menu.date].pk,
                self.dey.pk,
            )

    def test_catalog_repricing_does_not_change_monthly_prices(self):
        before = self.resolve(self.azar_menu)

        Food.objects.filter(pk=self.food.pk).update(
            price=900000,
            container_price=50000,
        )

        Side.objects.filter(pk=self.side.pk).update(
            price=99000,
        )

        Drink.objects.filter(pk=self.drink.pk).update(
            price=88000,
        )

        self.assertEqual(
            self.resolve(self.azar_menu),
            before,
        )

    def test_missing_period_is_rejected(self):
        menu = Menu.objects.create(
            date=date(2027, 1, 21),
            food=self.food,
            category=self.category,
        )

        with self.assertRaises(ValidationError) as caught:
            self.resolve(menu)

        self.assertIn('تعریف نشده', str(caught.exception))

    def test_unlocked_period_is_rejected(self):
        MonthlyPricingService.unlock_period(
            period_id=self.azar.pk,
            actor=self.actor,
            reason='Resolver test',
        )

        with self.assertRaises(ValidationError) as caught:
            self.resolve(self.azar_menu)

        self.assertIn('قفل نشده', str(caught.exception))

    def test_missing_food_price_is_rejected(self):
        other_food = Food.objects.create(
            name='Unpriced monthly food',
            price=100000,
            container_price=10000,
        )

        Menu.objects.filter(pk=self.azar_menu.pk).update(
            food=other_food,
        )

        self.azar_menu.refresh_from_db()

        with self.assertRaises(ValidationError) as caught:
            self.resolve(self.azar_menu)

        self.assertIn('menu', caught.exception.detail)

    def test_missing_side_price_is_rejected(self):
        self.side = Side.objects.create(
            name='Unpriced monthly side',
            price=10000,
        )

        with self.assertRaises(ValidationError) as caught:
            self.resolve(self.azar_menu)

        self.assertIn('sides', caught.exception.detail)

    def test_missing_drink_price_is_rejected(self):
        self.drink = Drink.objects.create(
            name='Unpriced monthly drink',
            price=5000,
        )

        with self.assertRaises(ValidationError) as caught:
            self.resolve(self.azar_menu)

        self.assertIn('drinks', caught.exception.detail)

    def test_zero_monthly_prices_are_valid(self):
        MonthlyPricingService.unlock_period(
            period_id=self.azar.pk,
            actor=self.actor,
            reason='Zero price test',
        )

        MonthlyPricingService.set_prices(
            period_id=self.azar.pk,
            actor=self.actor,
            foods=[
                {
                    'food_id': self.food.pk,
                    'price': 0,
                    'container_price': 0,
                },
            ],
            sides=[
                {
                    'side_id': self.side.pk,
                    'price': 0,
                },
            ],
            drinks=[
                {
                    'drink_id': self.drink.pk,
                    'price': 0,
                },
            ],
        )

        MonthlyPricingService.lock_period(
            period_id=self.azar.pk,
            actor=self.actor,
        )

        prices, sides, drinks = self.resolve(self.azar_menu)

        self.assertEqual(
            prices,
            {
                'food_price': 0,
                'side_price': 0,
                'drink_price': 0,
            },
        )

        self.assertEqual(sides, [(self.side.pk, 1, 0)])
        self.assertEqual(drinks, [(self.drink.pk, 1, 0)])

    def test_wrong_service_month_is_rejected(self):
        with transaction.atomic():
            periods = ReservationPricing.lock_periods(
                [self.dey_menu],
            )

            with self.assertRaises(ValidationError) as caught:
                ReservationPricing.monthly(
                    self.azar_menu,
                    periods[self.dey_menu.date],
                    None,
                    None,
                    side_selections=[],
                    drink_selections=[],
                )

            self.assertIn('menu', caught.exception.detail)

    def test_multiselect_uses_monthly_unit_prices(self):
        other_side = Side.objects.create(
            name='Second monthly side',
            price=99000,
        )

        other_drink = Drink.objects.create(
            name='Second monthly drink',
            price=88000,
        )

        MonthlyPricingService.unlock_period(
            period_id=self.azar.pk,
            actor=self.actor,
            reason='Multiselect test',
        )

        MonthlyPricingService.set_prices(
            period_id=self.azar.pk,
            actor=self.actor,
            sides=[
                {
                    'side_id': other_side.pk,
                    'price': 30000,
                },
            ],
            drinks=[
                {
                    'drink_id': other_drink.pk,
                    'price': 15000,
                },
            ],
        )

        MonthlyPricingService.lock_period(
            period_id=self.azar.pk,
            actor=self.actor,
        )

        with transaction.atomic():
            periods = ReservationPricing.lock_periods(
                [self.azar_menu],
            )

            prices, sides, drinks = ReservationPricing.monthly(
                self.azar_menu,
                periods[self.azar_menu.date],
                None,
                None,
                side_selections=[
                    (self.side, 2),
                    (other_side, 3),
                ],
                drink_selections=[
                    (self.drink, 1),
                    (other_drink, 2),
                ],
            )

        self.assertEqual(
            prices,
            {
                'food_price': 160000,
                'side_price': 0,
                'drink_price': 0,
            },
        )

        self.assertEqual(
            sides,
            [
                (self.side.pk, 2, 20000),
                (other_side.pk, 3, 30000),
            ],
        )

        self.assertEqual(
            drinks,
            [
                (self.drink.pk, 1, 10000),
                (other_drink.pk, 2, 15000),
            ],
        )

    def prepare_reservation_context(self):
        from datetime import UTC, datetime
        from unittest.mock import patch

        from core.models import Building

        clock = patch(
            'food.services.deadlines._local_now',
            return_value=datetime(2026, 12, 1, 8, tzinfo=UTC),
        )
        clock.start()
        self.addCleanup(clock.stop)

        self.employee = get_user_model().objects.create_user(
            username='monthly-integration-employee',
            password='test-only-password',
            must_change_password=False,
        )

        self.building = Building.objects.create(
            number='07',
            is_active=True,
        )

    def reservation_row(self, menu, **values):
        return {
            'menu': menu,
            'building': self.building,
            **values,
        }

    def set_azar_food_price(self, price):
        MonthlyPricingService.unlock_period(
            period_id=self.azar.pk,
            actor=self.actor,
            reason='Financial boundary test',
        )

        MonthlyPricingService.set_prices(
            period_id=self.azar.pk,
            actor=self.actor,
            foods=[
                {
                    'food_id': self.food.pk,
                    'price': price,
                    'container_price': 0,
                },
            ],
        )

        MonthlyPricingService.lock_period(
            period_id=self.azar.pk,
            actor=self.actor,
        )

    def assert_no_reservation_history(self):
        from food.models import (
            Reservation,
            ReservationDrinkItem,
            ReservationItem,
            ReservationSideItem,
        )

        self.assertFalse(Reservation.objects.exists())
        self.assertFalse(ReservationItem.objects.exists())
        self.assertFalse(ReservationSideItem.objects.exists())
        self.assertFalse(ReservationDrinkItem.objects.exists())

    def test_batch_reservation_persists_independent_monthly_prices(self):
        from food.models import Reservation
        from food.services.reservations import ReservationService

        self.prepare_reservation_context()

        reservations = ReservationService.create(
            self.employee,
            [
                self.reservation_row(
                    menu,
                    side=self.side,
                    drink=self.drink,
                    food_quantity=2,
                )
                for menu in (self.dey_menu, self.azar_menu)
            ],
            cutoff_hour=10,
        )

        self.assertEqual(len(reservations), 2)
        self.assertEqual(Reservation.objects.count(), 2)

        expected = {
            self.azar_menu.pk: (160000, 20000, 10000, 350000),
            self.dey_menu.pk: (195000, 25000, 12000, 427000),
        }

        for reservation in reservations:
            reservation.refresh_from_db()
            item = reservation.current_item

            self.assertEqual(
                (
                    item.food_price,
                    item.side_price,
                    item.drink_price,
                    item.total_price,
                ),
                expected[reservation.menu_id],
            )

            self.assertEqual(reservation.items.count(), 1)
            self.assertTrue(item.is_current)
            self.assertTrue(item.is_sealed)
            self.assertFalse(item.is_cancelled)

    def test_batch_missing_period_leaves_no_financial_history(self):
        from food.services.reservations import ReservationService

        self.prepare_reservation_context()

        missing_menu = Menu.objects.create(
            date=date(2027, 1, 21),
            food=self.food,
            category=self.category,
        )

        with self.assertRaises(ValidationError) as caught:
            ReservationService.create(
                self.employee,
                [
                    self.reservation_row(self.azar_menu),
                    self.reservation_row(missing_menu),
                ],
                cutoff_hour=10,
            )

        self.assertIn('menu', caught.exception.detail)
        self.assertIn('تعریف نشده', str(caught.exception))
        self.assert_no_reservation_history()

    def test_batch_missing_side_price_rolls_back_first_reservation(self):
        from food.services.reservations import ReservationService

        self.prepare_reservation_context()

        unpriced_side = Side.objects.create(
            name='Unpriced batch side',
            price=15000,
        )

        with self.assertRaises(ValidationError) as caught:
            ReservationService.create(
                self.employee,
                [
                    self.reservation_row(
                        self.azar_menu,
                        side=self.side,
                        drink=self.drink,
                    ),
                    self.reservation_row(
                        self.dey_menu,
                        side=unpriced_side,
                    ),
                ],
                cutoff_hour=10,
            )

        self.assertIn('sides', caught.exception.detail)
        self.assert_no_reservation_history()

    def test_failed_monthly_revision_preserves_sealed_history(self):
        from food.services.reservations import ReservationService

        self.prepare_reservation_context()

        reservation = ReservationService.create(
            self.employee,
            [
                self.reservation_row(
                    self.azar_menu,
                    side=self.side,
                    drink=self.drink,
                ),
            ],
            cutoff_hour=10,
        )[0]

        before = reservation.current_item

        unpriced_drink = Drink.objects.create(
            name='Unpriced revision drink',
            price=9000,
        )

        with self.assertRaises(ValidationError) as caught:
            ReservationService.revise(
                reservation,
                {'drink': unpriced_drink},
                cutoff_hour=10,
            )

        self.assertIn('drinks', caught.exception.detail)

        reservation.refresh_from_db()
        before.refresh_from_db()

        self.assertEqual(reservation.items.count(), 1)
        self.assertEqual(reservation.current_item.pk, before.pk)
        self.assertTrue(before.is_current)
        self.assertTrue(before.is_sealed)
        self.assertFalse(before.is_cancelled)

        self.assertEqual(before.total_price, 190000)

        self.assertEqual(
            list(
                before.side_items.values_list(
                    'side_id',
                    'quantity',
                    'unit_price',
                )
            ),
            [(self.side.pk, 1, 20000)],
        )

        self.assertEqual(
            list(
                before.drink_items.values_list(
                    'drink_id',
                    'quantity',
                    'unit_price',
                )
            ),
            [(self.drink.pk, 1, 10000)],
        )

    def test_reservation_accepts_exact_maximum_total(self):
        from food.services.reservations import ReservationService
        from food.validators import MAX_PRICE

        self.prepare_reservation_context()
        self.set_azar_food_price(MAX_PRICE - 20000)

        reservation = ReservationService.create(
            self.employee,
            [
                self.reservation_row(
                    self.azar_menu,
                    side=self.side,
                ),
            ],
            cutoff_hour=10,
        )[0]

        item = reservation.current_item

        self.assertEqual(item.total_price, MAX_PRICE)
        self.assertEqual(item.food_price, MAX_PRICE - 20000)
        self.assertEqual(item.side_price, 20000)
        self.assertTrue(item.is_sealed)

    def test_reservation_rejects_total_one_above_maximum(self):
        from food.services.reservations import ReservationService
        from food.validators import MAX_PRICE

        self.prepare_reservation_context()
        self.set_azar_food_price(MAX_PRICE - 19999)

        with self.assertRaises(ValidationError) as caught:
            ReservationService.create(
                self.employee,
                [
                    self.reservation_row(
                        self.azar_menu,
                        side=self.side,
                    ),
                ],
                cutoff_hour=10,
            )

        self.assertIn('total_price', caught.exception.detail)
        self.assert_no_reservation_history()

    def test_revision_overflow_preserves_current_snapshot(self):
        from food.models import Reservation
        from food.services.reservations import ReservationService
        from food.validators import MAX_PRICE

        self.prepare_reservation_context()
        self.set_azar_food_price(MAX_PRICE)

        reservation = ReservationService.create(
            self.employee,
            [self.reservation_row(self.azar_menu)],
            cutoff_hour=10,
        )[0]

        before = reservation.current_item

        with self.assertRaises(ValidationError) as caught:
            ReservationService.revise(
                reservation,
                {'food_quantity': 2},
                cutoff_hour=10,
            )

        self.assertIn('total_price', caught.exception.detail)

        reservation.refresh_from_db()
        before.refresh_from_db()

        self.assertEqual(
            reservation.status,
            Reservation.Status.RESERVED,
        )
        self.assertEqual(reservation.items.count(), 1)
        self.assertEqual(reservation.current_item.pk, before.pk)
        self.assertEqual(before.food_quantity, 1)
        self.assertEqual(before.total_price, MAX_PRICE)
        self.assertTrue(before.is_current)
        self.assertTrue(before.is_sealed)

    def test_food_quantity_outside_storage_range_is_rejected(self):
        from food.services.reservations import ReservationService

        self.prepare_reservation_context()

        for quantity in (0, -1, 32768, True, 1.5):
            with self.subTest(quantity=quantity):
                with self.assertRaises(ValidationError) as caught:
                    ReservationService.create(
                        self.employee,
                        [
                            self.reservation_row(
                                self.azar_menu,
                                food_quantity=quantity,
                            ),
                        ],
                        cutoff_hour=10,
                    )

                self.assertIn(
                    'food_quantity',
                    caught.exception.detail,
                )
                self.assert_no_reservation_history()

    def test_side_quantity_outside_storage_range_is_rejected(self):
        from food.services.reservations import ReservationService

        self.prepare_reservation_context()

        for quantity in (0, -1, 2147483648, True, 1.5):
            with self.subTest(quantity=quantity):
                with self.assertRaises(ValidationError) as caught:
                    ReservationService.create(
                        self.employee,
                        [
                            self.reservation_row(
                                self.azar_menu,
                                sides=[
                                    {
                                        'side': self.side,
                                        'quantity': quantity,
                                    },
                                ],
                            ),
                        ],
                        cutoff_hour=10,
                    )

                self.assertIn('sides', caught.exception.detail)
                self.assert_no_reservation_history()

    def test_drink_quantity_outside_storage_range_is_rejected(self):
        from food.services.reservations import ReservationService

        self.prepare_reservation_context()

        for quantity in (0, -1, 2147483648, True, 1.5):
            with self.subTest(quantity=quantity):
                with self.assertRaises(ValidationError) as caught:
                    ReservationService.create(
                        self.employee,
                        [
                            self.reservation_row(
                                self.azar_menu,
                                drinks=[
                                    {
                                        'drink': self.drink,
                                        'quantity': quantity,
                                    },
                                ],
                            ),
                        ],
                        cutoff_hour=10,
                    )

                self.assertIn('drinks', caught.exception.detail)
                self.assert_no_reservation_history()

    def monthly_pricing_response(
        self,
        *,
        year=1405,
        month=9,
        authenticate=True,
        initial_password=False,
    ):
        from rest_framework.test import APIClient

        from django.urls import reverse

        client = APIClient()

        if authenticate:
            employee = get_user_model().objects.create_user(
                username='monthly-api-employee',
                password='test-only-password',
                must_change_password=initial_password,
            )

            client.force_authenticate(user=employee)

        return client.get(
            reverse('reservation-monthly-pricing'),
            {
                'year': year,
                'month': month,
            },
        )

    def assert_monthly_pricing_payload(
        self,
        response,
        *,
        month,
        pricing_status,
        sides,
        drinks,
        year=1405,
    ):
        self.assertEqual(response.status_code, 200)

        self.assertEqual(
            response.json(),
            {
                'jalali_year': year,
                'jalali_month': month,
                'pricing_status': pricing_status,
                'sides': sides,
                'drinks': drinks,
            },
        )

    def test_monthly_api_returns_azar_prices(self):
        response = self.monthly_pricing_response(month=9)

        self.assert_monthly_pricing_payload(
            response,
            month=9,
            pricing_status='ready',
            sides=[{'id': self.side.pk, 'price': 20000}],
            drinks=[{'id': self.drink.pk, 'price': 10000}],
        )

    def test_monthly_api_returns_dey_prices(self):
        response = self.monthly_pricing_response(month=10)

        self.assert_monthly_pricing_payload(
            response,
            month=10,
            pricing_status='ready',
            sides=[{'id': self.side.pk, 'price': 25000}],
            drinks=[{'id': self.drink.pk, 'price': 12000}],
        )

    def test_monthly_api_returns_empty_missing_period(self):
        response = self.monthly_pricing_response(month=11)

        self.assert_monthly_pricing_payload(
            response,
            month=11,
            pricing_status='period_missing',
            sides=[],
            drinks=[],
        )

    def test_monthly_api_does_not_expose_unlocked_prices(self):
        MonthlyPricingService.unlock_period(
            period_id=self.azar.pk,
            actor=self.actor,
            reason='Employee API visibility test',
        )

        response = self.monthly_pricing_response(month=9)

        self.assert_monthly_pricing_payload(
            response,
            month=9,
            pricing_status='period_unlocked',
            sides=[],
            drinks=[],
        )

    def test_monthly_api_preserves_zero_prices(self):
        MonthlyPricingService.unlock_period(
            period_id=self.azar.pk,
            actor=self.actor,
            reason='Zero API price test',
        )

        MonthlyPricingService.set_prices(
            period_id=self.azar.pk,
            actor=self.actor,
            sides=[
                {
                    'side_id': self.side.pk,
                    'price': 0,
                },
            ],
            drinks=[
                {
                    'drink_id': self.drink.pk,
                    'price': 0,
                },
            ],
        )

        MonthlyPricingService.lock_period(
            period_id=self.azar.pk,
            actor=self.actor,
        )

        response = self.monthly_pricing_response(month=9)

        self.assert_monthly_pricing_payload(
            response,
            month=9,
            pricing_status='ready',
            sides=[{'id': self.side.pk, 'price': 0}],
            drinks=[{'id': self.drink.pk, 'price': 0}],
        )

    def test_monthly_api_excludes_unpriced_catalog_products(self):
        Side.objects.create(
            name='Unpriced API side',
            price=99999,
        )

        Drink.objects.create(
            name='Unpriced API drink',
            price=88888,
        )

        response = self.monthly_pricing_response(month=9)

        self.assert_monthly_pricing_payload(
            response,
            month=9,
            pricing_status='ready',
            sides=[{'id': self.side.pk, 'price': 20000}],
            drinks=[{'id': self.drink.pk, 'price': 10000}],
        )

    def test_monthly_api_ignores_catalog_repricing(self):
        Side.objects.filter(pk=self.side.pk).update(
            price=999999,
        )

        Drink.objects.filter(pk=self.drink.pk).update(
            price=888888,
        )

        response = self.monthly_pricing_response(month=10)

        self.assert_monthly_pricing_payload(
            response,
            month=10,
            pricing_status='ready',
            sides=[{'id': self.side.pk, 'price': 25000}],
            drinks=[{'id': self.drink.pk, 'price': 12000}],
        )

    def test_monthly_api_rejects_invalid_parameters(self):
        from rest_framework.test import APIClient

        from django.urls import reverse

        client = APIClient()
        client.force_authenticate(user=self.actor)

        invalid_values = (
            (0, 9, 'year'),
            (-1, 9, 'year'),
            (9377, 9, 'year'),
            ('invalid', 9, 'year'),
            ('1405.5', 9, 'year'),
            (1405, 0, 'month'),
            (1405, 13, 'month'),
            (1405, -1, 'month'),
            (1405, 'invalid', 'month'),
            (1405, '9.5', 'month'),
        )

        for year, month, field in invalid_values:
            with self.subTest(year=year, month=month):
                response = client.get(
                    reverse('reservation-monthly-pricing'),
                    {'year': year, 'month': month},
                )

                self.assertEqual(response.status_code, 400)
                self.assertIn(field, response.json())

    def test_monthly_api_requires_both_parameters(self):
        from rest_framework.test import APIClient

        from django.urls import reverse

        client = APIClient()
        client.force_authenticate(user=self.actor)

        url = reverse('reservation-monthly-pricing')

        for params, missing_fields in (
            ({}, {'year', 'month'}),
            ({'year': 1405}, {'month'}),
            ({'month': 9}, {'year'}),
        ):
            with self.subTest(params=params):
                response = client.get(url, params)

                self.assertEqual(response.status_code, 400)

                self.assertTrue(
                    missing_fields.issubset(response.json()),
                )

    def test_monthly_api_rejects_anonymous_user(self):
        response = self.monthly_pricing_response(
            authenticate=False,
        )

        self.assertIn(response.status_code, (401, 403))
        self.assertNotIn('sides', response.json())
        self.assertNotIn('drinks', response.json())

    def test_monthly_api_rejects_initial_password_user(self):
        response = self.monthly_pricing_response(
            initial_password=True,
        )

        self.assertEqual(response.status_code, 403)
        self.assertNotIn('sides', response.json())
        self.assertNotIn('drinks', response.json())

    def test_monthly_pricing_selector_uses_one_query(self):
        from food.selectors.menus import monthly_reservation_pricing

        for month in (9, 10, 11):
            with self.subTest(month=month):
                with self.assertNumQueries(1):
                    result = monthly_reservation_pricing(
                        year=1405,
                        month=month,
                    )

                self.assertEqual(result['jalali_month'], month)

        MonthlyPricingService.unlock_period(
            period_id=self.azar.pk,
            actor=self.actor,
            reason='Selector query count test',
        )

        with self.assertNumQueries(1):
            result = monthly_reservation_pricing(
                year=1405,
                month=9,
            )

        self.assertEqual(
            result['pricing_status'],
            'period_unlocked',
        )

        self.assertEqual(result['sides'], [])
        self.assertEqual(result['drinks'], [])


class MonthlyPricingManagementAPITests(TestCase):
    def setUp(self):
        from rest_framework.test import APIClient

        self.client = APIClient()

        self.actor = get_user_model().objects.create_user(
            username='pricing-management-admin',
            password='test-password',
            is_superuser=True,
            is_staff=True,
            must_change_password=False,
        )

        self.employee = get_user_model().objects.create_user(
            username='pricing-management-employee',
            password='test-password',
            must_change_password=False,
        )

        self.food = Food.objects.create(
            name='Management test food',
            price=150000,
            container_price=10000,
        )

        self.side = Side.objects.create(
            name='Management test side',
            price=20000,
        )

        self.drink = Drink.objects.create(
            name='Management test drink',
            price=10000,
        )

        self.period = MonthlyPricingService.create_period(
            year=1405,
            month=9,
            actor=self.actor,
        )

        self.client.force_authenticate(user=self.actor)

    @staticmethod
    def url(action, period_id=None):
        from django.urls import reverse

        kwargs = None if period_id is None else {'pk': period_id}

        return reverse(
            f'monthly-pricing-{action}',
            kwargs=kwargs,
        )

    def price_payload(self):
        return {
            'foods': [
                {
                    'food_id': self.food.pk,
                    'price': 180000,
                    'container_price': 15000,
                },
            ],
            'sides': [
                {
                    'side_id': self.side.pk,
                    'price': 25000,
                },
            ],
            'drinks': [
                {
                    'drink_id': self.drink.pk,
                    'price': 12000,
                },
            ],
        }

    def populate_period(self, period=None):
        period = period or self.period

        return MonthlyPricingService.set_prices(
            period_id=period.pk,
            actor=self.actor,
            **self.price_payload(),
        )

    def lock_period(self):
        self.populate_period()

        return MonthlyPricingService.lock_period(
            period_id=self.period.pk,
            actor=self.actor,
        )

    def authorize(self, *permissions):
        from django.contrib.auth.models import Group, Permission

        group = Group.objects.create(
            name='Monthly pricing test group',
        )

        group.permissions.set(
            Permission.objects.filter(
                content_type__app_label='food',
                codename__in=permissions,
            ),
        )

        self.employee.groups.add(group)

        user = get_user_model().objects.get(
            pk=self.employee.pk,
        )

        self.client.force_authenticate(user=user)

        return user

    def assert_operation(self, response, period_id, status_code=200):
        self.assertEqual(
            response.status_code,
            status_code,
            response.data,
        )

        self.assertEqual(
            response.json(),
            {'id': period_id},
        )

    def test_management_lists_periods(self):
        response = self.client.get(self.url('list'))

        self.assertEqual(response.status_code, 200)

        self.assertEqual(len(response.json()), 1)

        period = response.json()[0]

        self.assertEqual(period['id'], self.period.pk)
        self.assertEqual(period['jalali_year'], 1405)
        self.assertEqual(period['jalali_month'], 9)
        self.assertFalse(period['is_locked'])
        self.assertFalse(period['has_reservations'])
        self.assertNotIn('foods', period)

    def test_management_retrieves_full_period_prices(self):
        self.populate_period()

        response = self.client.get(
            self.url('detail', self.period.pk),
        )

        self.assertEqual(response.status_code, 200)

        result = response.json()

        self.assertEqual(
            result['foods'],
            [
                {
                    'food_id': self.food.pk,
                    'price': 180000,
                    'container_price': 15000,
                    'total_price': 195000,
                },
            ],
        )

        self.assertEqual(
            result['sides'],
            self.price_payload()['sides'],
        )

        self.assertEqual(
            result['drinks'],
            self.price_payload()['drinks'],
        )

    def test_management_creates_period(self):
        response = self.client.post(
            self.url('list'),
            {'year': 1405, 'month': 10},
            format='json',
        )

        period = PricingPeriod.objects.get(
            jalali_year=1405,
            jalali_month=10,
        )

        self.assert_operation(
            response,
            period.pk,
            status_code=201,
        )

        self.assertFalse(period.is_locked)

    def test_management_updates_prices(self):
        response = self.client.patch(
            self.url('prices', self.period.pk),
            self.price_payload(),
            format='json',
        )

        self.assert_operation(response, self.period.pk)

        self.assertEqual(
            FoodPrice.objects.get(
                period=self.period,
                food=self.food,
            ).total_price,
            195000,
        )

    def test_management_copies_catalog_prices(self):
        response = self.client.post(
            self.url('copy-catalog', self.period.pk),
        )

        self.assert_operation(response, self.period.pk)

        self.assertEqual(
            FoodPrice.objects.get(
                period=self.period,
                food=self.food,
            ).total_price,
            160000,
        )

    def test_management_copies_previous_month_prices(self):
        self.lock_period()

        next_period = MonthlyPricingService.create_period(
            year=1405,
            month=10,
            actor=self.actor,
        )

        response = self.client.post(
            self.url('copy-previous', next_period.pk),
        )

        self.assert_operation(response, next_period.pk)

        self.assertEqual(
            FoodPrice.objects.get(
                period=next_period,
                food=self.food,
            ).total_price,
            195000,
        )

        next_period.refresh_from_db()

        self.assertFalse(next_period.is_locked)

    def test_management_locks_period(self):
        self.populate_period()

        response = self.client.post(
            self.url('lock', self.period.pk),
        )

        self.assert_operation(response, self.period.pk)

        self.period.refresh_from_db()

        self.assertTrue(self.period.is_locked)
        self.assertEqual(
            self.period.locked_by_id,
            self.actor.pk,
        )

    def test_management_unlocks_period_with_audit_reason(self):
        self.lock_period()

        response = self.client.post(
            self.url('unlock', self.period.pk),
            {'reason': 'Correct monthly prices'},
            format='json',
        )

        self.assert_operation(response, self.period.pk)

        self.period.refresh_from_db()

        self.assertFalse(self.period.is_locked)

        log = PricingAuditLog.objects.get(
            period=self.period,
            action=PricingAuditLog.Action.UNLOCK,
        )

        self.assertEqual(
            log.reason,
            'Correct monthly prices',
        )

    def test_management_denies_anonymous_user(self):
        self.client.force_authenticate(user=None)

        response = self.client.get(self.url('list'))

        self.assertIn(response.status_code, (401, 403))

    def test_management_denies_employee_without_permission(self):
        self.client.force_authenticate(user=self.employee)

        for action in ('detail', 'audit'):
            response = self.client.get(
                self.url(action, self.period.pk),
            )

            self.assertEqual(response.status_code, 403)

        response = self.client.get(self.url('list'))

        self.assertEqual(response.status_code, 403)

    def test_view_permission_does_not_grant_mutation_access(self):
        self.populate_period()

        self.authorize('view_monthly_pricing')

        response = self.client.get(
            self.url('detail', self.period.pk),
        )

        self.assertEqual(response.status_code, 200)

        response = self.client.patch(
            self.url('prices', self.period.pk),
            self.price_payload(),
            format='json',
        )

        self.assertEqual(response.status_code, 403)

        response = self.client.post(
            self.url('lock', self.period.pk),
        )

        self.assertEqual(response.status_code, 403)

    def test_manage_permission_does_not_grant_view_or_lock(self):
        self.authorize('manage_monthly_pricing')

        response = self.client.patch(
            self.url('prices', self.period.pk),
            self.price_payload(),
            format='json',
        )

        self.assert_operation(response, self.period.pk)

        response = self.client.get(
            self.url('detail', self.period.pk),
        )

        self.assertEqual(response.status_code, 403)

        response = self.client.post(
            self.url('lock', self.period.pk),
        )

        self.assertEqual(response.status_code, 403)

    def test_lock_permission_does_not_grant_view_or_unlock(self):
        self.populate_period()

        self.authorize('lock_monthly_pricing')

        response = self.client.post(
            self.url('lock', self.period.pk),
        )

        self.assert_operation(response, self.period.pk)

        response = self.client.get(
            self.url('detail', self.period.pk),
        )

        self.assertEqual(response.status_code, 403)

        response = self.client.post(
            self.url('unlock', self.period.pk),
            {'reason': 'Unauthorized unlock'},
            format='json',
        )

        self.assertEqual(response.status_code, 403)

        self.period.refresh_from_db()

        self.assertTrue(self.period.is_locked)

    def test_management_denies_initial_password_user(self):
        user = self.authorize('view_monthly_pricing')

        user.must_change_password = True

        user.save(update_fields=['must_change_password'])

        response = self.client.get(self.url('list'))

        self.assertEqual(response.status_code, 403)

    def test_locked_period_prices_cannot_be_modified(self):
        self.lock_period()

        response = self.client.patch(
            self.url('prices', self.period.pk),
            self.price_payload(),
            format='json',
        )

        self.assertEqual(response.status_code, 400)

        self.assertEqual(
            FoodPrice.objects.get(
                period=self.period,
                food=self.food,
            ).total_price,
            195000,
        )

    def test_management_rejects_empty_unlock_reason(self):
        self.lock_period()

        response = self.client.post(
            self.url('unlock', self.period.pk),
            {'reason': '   '},
            format='json',
        )

        self.assertEqual(response.status_code, 400)

        self.period.refresh_from_db()

        self.assertTrue(self.period.is_locked)

    def test_management_rejects_direct_period_deletion(self):
        response = self.client.delete(
            self.url('detail', self.period.pk),
        )

        self.assertEqual(response.status_code, 405)

        self.assertTrue(
            PricingPeriod.objects.filter(
                pk=self.period.pk,
            ).exists(),
        )

    def test_management_audit_is_paginated(self):
        self.populate_period()

        response = self.client.get(
            self.url('audit', self.period.pk),
        )

        self.assertEqual(response.status_code, 200)

        result = response.json()

        self.assertEqual(
            set(result),
            {'count', 'next', 'previous', 'results'},
        )

        self.assertEqual(result['count'], 2)

        self.assertEqual(
            result['results'][0]['action'],
            PricingAuditLog.Action.UPDATE,
        )

    def test_management_list_selector_uses_one_query(self):
        from food.selectors.monthly_pricing import pricing_periods
        from food.serializers.monthly_pricing import (
            PricingPeriodSerializer,
        )

        with self.assertNumQueries(1):
            result = PricingPeriodSerializer(
                pricing_periods(),
                many=True,
            ).data

        self.assertEqual(len(result), 1)
        self.assertFalse(result[0]['has_reservations'])

    def test_management_detail_selector_uses_one_query(self):
        from food.selectors.monthly_pricing import (
            pricing_period_details,
        )
        from food.serializers.monthly_pricing import (
            PricingPeriodDetailSerializer,
        )

        self.populate_period()

        with self.assertNumQueries(1):
            period = pricing_period_details().get(
                pk=self.period.pk,
            )

            result = PricingPeriodDetailSerializer(period).data

        self.assertEqual(
            result['foods'][0]['total_price'],
            195000,
        )

    def test_management_denies_inactive_authorized_user(self):
        user = self.authorize('view_monthly_pricing')

        user.is_active = False
        user.save(update_fields=['is_active'])

        self.assertTrue(
            user.groups.filter(
                permissions__codename='view_monthly_pricing',
            ).exists(),
        )

        response = self.client.get(self.url('list'))

        self.assertEqual(response.status_code, 403)

    def test_management_denies_superadmin_with_initial_password(self):
        self.actor.must_change_password = True

        self.actor.save(
            update_fields=['must_change_password'],
        )

        self.client.force_authenticate(user=self.actor)

        response = self.client.get(self.url('list'))

        self.assertEqual(response.status_code, 403)

    def create_financial_history(self, *, cancelled=False):
        from datetime import UTC, datetime
        from unittest.mock import patch

        from core.models import Building
        from food.models import Menu, MenuCategory
        from food.services.reservations import ReservationService

        category = MenuCategory.objects.create(
            name='Management security category',
            slug='management-security-category',
        )

        menu = Menu.objects.create(
            date=date(2026, 12, 21),
            food=self.food,
            category=category,
        )

        building = Building.objects.create(
            number='07',
            is_active=True,
        )

        self.lock_period()

        with patch(
            'food.services.deadlines._local_now',
            return_value=datetime(
                2026,
                12,
                1,
                8,
                tzinfo=UTC,
            ),
        ):
            reservation = ReservationService.create(
                self.employee,
                [
                    {
                        'menu': menu,
                        'building': building,
                    },
                ],
                cutoff_hour=10,
            )[0]

            if cancelled:
                ReservationService.revise(
                    reservation,
                    {},
                    cancelled=True,
                    cutoff_hour=10,
                )

        reservation.refresh_from_db()

        return reservation

    def assert_unlock_rejected_without_changes(self):
        before = PricingAuditLog.objects.filter(
            period=self.period,
        ).count()

        response = self.client.post(
            self.url('unlock', self.period.pk),
            {'reason': 'Security verification'},
            format='json',
        )

        self.assertEqual(response.status_code, 400)

        self.period.refresh_from_db()

        self.assertTrue(self.period.is_locked)

        self.assertEqual(
            self.period.locked_by_id,
            self.actor.pk,
        )

        self.assertEqual(
            PricingAuditLog.objects.filter(
                period=self.period,
            ).count(),
            before,
        )

        response = self.client.get(
            self.url('detail', self.period.pk),
        )

        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.json()['has_reservations'])

    def test_management_cannot_unlock_reserved_period(self):
        from food.models import Reservation

        reservation = self.create_financial_history()

        self.assertEqual(
            reservation.status,
            Reservation.Status.RESERVED,
        )

        self.assert_unlock_rejected_without_changes()

    def test_management_cannot_unlock_cancelled_reservation_period(self):
        from food.models import Reservation

        reservation = self.create_financial_history(
            cancelled=True,
        )

        self.assertEqual(
            reservation.status,
            Reservation.Status.CANCELLED,
        )

        self.assertTrue(
            reservation.current_item.is_cancelled,
        )

        self.assertEqual(
            reservation.current_item.total_price,
            0,
        )

        self.assert_unlock_rejected_without_changes()

    def test_management_audit_paginates_multiple_pages(self):
        for index in range(25):
            MonthlyPricingService.set_prices(
                period_id=self.period.pk,
                actor=self.actor,
                foods=[
                    {
                        'food_id': self.food.pk,
                        'price': 180000 + index,
                        'container_price': 15000,
                    },
                ],
            )

        url = self.url('audit', self.period.pk)

        first = self.client.get(url, {'page': 1})
        second = self.client.get(url, {'page': 2})

        self.assertEqual(first.status_code, 200)
        self.assertEqual(second.status_code, 200)

        first = first.json()
        second = second.json()

        self.assertEqual(first['count'], 26)
        self.assertEqual(second['count'], 26)

        self.assertEqual(len(first['results']), 20)
        self.assertEqual(len(second['results']), 6)

        self.assertIsNone(first['previous'])
        self.assertIsNotNone(first['next'])

        self.assertIsNotNone(second['previous'])
        self.assertIsNone(second['next'])

        actual = [entry['id'] for entry in first['results'] + second['results']]

        expected = list(
            PricingAuditLog.objects.filter(
                period=self.period,
            )
            .order_by('-datetime_created', '-pk')
            .values_list('pk', flat=True)
        )

        self.assertEqual(actual, expected)
        self.assertEqual(len(set(actual)), 26)

    def test_management_rejects_direct_period_update(self):
        response = self.client.patch(
            self.url('detail', self.period.pk),
            {
                'is_locked': True,
                'jalali_month': 10,
            },
            format='json',
        )

        self.assertEqual(response.status_code, 405)

        self.period.refresh_from_db()

        self.assertFalse(self.period.is_locked)
        self.assertEqual(self.period.jalali_month, 9)

    def test_unknown_management_action_is_denied(self):
        from types import SimpleNamespace

        from food.permissions import (
            IsMonthlyPricingAuthorized,
        )

        permission = IsMonthlyPricingAuthorized()

        employee = self.authorize(
            'view_monthly_pricing',
            'manage_monthly_pricing',
            'lock_monthly_pricing',
        )

        view = SimpleNamespace(action='unknown_action')

        for user in (employee, self.actor):
            with self.subTest(user=user.pk):
                request = SimpleNamespace(
                    user=user,
                    method='POST',
                )

                self.assertFalse(
                    permission.has_permission(request, view),
                )

    def test_management_rejects_food_and_container_overflow(self):
        from food.validators import MAX_PRICE

        before = PricingAuditLog.objects.filter(
            period=self.period,
        ).count()

        response = self.client.patch(
            self.url('prices', self.period.pk),
            {
                'foods': [
                    {
                        'food_id': self.food.pk,
                        'price': MAX_PRICE,
                        'container_price': 1,
                    },
                ],
            },
            format='json',
        )

        self.assertEqual(response.status_code, 400)

        self.assertFalse(
            FoodPrice.objects.filter(
                period=self.period,
            ).exists(),
        )

        self.assertEqual(
            PricingAuditLog.objects.filter(
                period=self.period,
            ).count(),
            before,
        )


class MonthlyPricingBootstrapTests(TestCase):
    def setUp(self):
        from django.db.migrations.executor import MigrationExecutor

        from importlib import import_module

        use_legacy_pricing_contract()

        self.bootstrap = import_module('food.migrations.0029_bootstrap_monthly_pricing')

        executor = MigrationExecutor(connection)

        self.historical_apps = executor.loader.project_state(
            [
                ('food', '0028_enforce_current_revision'),
                ('core', '0017_customuser_auth_version'),
            ],
        ).apps

        historical_user = self.historical_apps.get_model(
            'core',
            'CustomUser',
        )

        auth_version_field = historical_user._meta.get_field(
            'auth_version',
        )

        self.assertEqual(auth_version_field.default, 0)
        self.assertFalse(auth_version_field.null)

    def run_bootstrap(self):
        from types import SimpleNamespace

        with transaction.atomic():
            self.bootstrap.bootstrap_monthly_pricing(
                self.historical_apps,
                SimpleNamespace(connection=connection),
            )

    def prepare_legacy_data(
        self,
        *,
        service_date=date(2026, 12, 8),
        menu_price=160000,
        snapshot_price=160000,
        side_price=15000,
        drink_price=20000,
    ):
        from food.models import ReservationDrinkItem, ReservationSideItem

        self.employee = get_user_model().objects.create_user(
            username='bootstrap-test-employee',
            password='test-password',
            must_change_password=False,
        )

        self.food = Food.objects.create(
            name='Bootstrap food',
            price=150000,
            container_price=10000,
        )

        self.side = Side.objects.create(
            name='Bootstrap side',
            price=15000,
        )

        self.drink = Drink.objects.create(
            name='Bootstrap drink',
            price=20000,
        )

        self.category = MenuCategory.objects.create(
            name='Bootstrap category',
            slug='bootstrap-category',
        )

        self.menu = Menu.objects.create(
            date=service_date,
            food=self.food,
            category=self.category,
            food_price=menu_price,
        )

        with transaction.atomic():
            self.reservation = Reservation.objects.create(
                user=self.employee,
                menu=self.menu,
            )

            self.revision = ReservationItem.objects.create(
                reservation=self.reservation,
                food_price=snapshot_price,
                is_sealed=False,
            )

            ReservationSideItem.objects.create(
                reservation_item=self.revision,
                side=self.side,
                quantity=1,
                unit_price=side_price,
            )

            ReservationDrinkItem.objects.create(
                reservation_item=self.revision,
                drink=self.drink,
                quantity=1,
                unit_price=drink_price,
            )

            ReservationItem.objects.filter(
                pk=self.revision.pk,
            ).update(is_sealed=True)

        self.revision.refresh_from_db()

    @staticmethod
    def financial_snapshot():
        from food.models import ReservationDrinkItem, ReservationSideItem

        return {
            model._meta.label: list(model.objects.order_by('pk').values())
            for model in (
                Food,
                Side,
                Drink,
                Menu,
                Reservation,
                ReservationItem,
                ReservationSideItem,
                ReservationDrinkItem,
            )
        }

    def assert_no_bootstrap_data(self):
        self.assertFalse(PricingPeriod.objects.exists())
        self.assertFalse(FoodPrice.objects.exists())
        self.assertFalse(SidePrice.objects.exists())
        self.assertFalse(DrinkPrice.objects.exists())
        self.assertFalse(PricingAuditLog.objects.exists())

        self.assertFalse(
            get_user_model()
            .objects.filter(
                username=self.bootstrap.SYSTEM_USERNAME,
            )
            .exists()
        )

    def test_empty_database_is_skipped(self):
        self.run_bootstrap()
        self.assert_no_bootstrap_data()

    def test_verified_prices_create_locked_period(self):
        self.prepare_legacy_data()

        self.run_bootstrap()

        period = PricingPeriod.objects.get(
            jalali_year=1405,
            jalali_month=9,
        )

        self.assertTrue(period.is_locked)
        self.assertIsNotNone(period.locked_at)
        self.assertIsNotNone(period.locked_by_id)

        self.assertEqual(
            period.gregorian_start,
            date(2026, 11, 22),
        )

        self.assertEqual(
            period.gregorian_end_exclusive,
            date(2026, 12, 22),
        )

        food = period.food_prices.get()
        self.assertEqual(food.price, 150000)
        self.assertEqual(food.container_price, 10000)
        self.assertEqual(food.total_price, 160000)

        self.assertEqual(
            period.side_prices.get().price,
            15000,
        )

        self.assertEqual(
            period.drink_prices.get().price,
            20000,
        )

    def test_financial_history_remains_identical(self):
        self.prepare_legacy_data()

        before = self.financial_snapshot()

        self.run_bootstrap()

        self.assertEqual(
            self.financial_snapshot(),
            before,
        )

    def test_menu_price_mismatch_aborts_bootstrap(self):
        self.prepare_legacy_data(menu_price=170000)

        before = self.financial_snapshot()

        with self.assertRaisesRegex(
            RuntimeError,
            'Legacy menu food price mismatch',
        ):
            self.run_bootstrap()

        self.assert_no_bootstrap_data()
        self.assertEqual(self.financial_snapshot(), before)

    def test_food_snapshot_mismatch_aborts_bootstrap(self):
        self.prepare_legacy_data(snapshot_price=170000)

        before = self.financial_snapshot()

        with self.assertRaisesRegex(
            RuntimeError,
            'Reservation food snapshot mismatch',
        ):
            self.run_bootstrap()

        self.assert_no_bootstrap_data()
        self.assertEqual(self.financial_snapshot(), before)

    def test_side_snapshot_mismatch_aborts_bootstrap(self):
        self.prepare_legacy_data(side_price=18000)

        before = self.financial_snapshot()

        with self.assertRaisesRegex(
            RuntimeError,
            'Side item snapshot mismatch',
        ):
            self.run_bootstrap()

        self.assert_no_bootstrap_data()
        self.assertEqual(self.financial_snapshot(), before)

    def test_drink_snapshot_mismatch_aborts_bootstrap(self):
        self.prepare_legacy_data(drink_price=25000)

        before = self.financial_snapshot()

        with self.assertRaisesRegex(
            RuntimeError,
            'Drink item snapshot mismatch',
        ):
            self.run_bootstrap()

        self.assert_no_bootstrap_data()
        self.assertEqual(self.financial_snapshot(), before)

    def test_existing_period_cannot_be_overwritten(self):
        self.prepare_legacy_data()

        existing = PricingPeriod.objects.create(
            jalali_year=1405,
            jalali_month=9,
        )

        before = MonthlyPricingService.snapshot(existing)

        with self.assertRaisesRegex(
            RuntimeError,
            'Target period already exists',
        ):
            self.run_bootstrap()

        existing.refresh_from_db()

        self.assertEqual(
            MonthlyPricingService.snapshot(existing),
            before,
        )

        self.assertEqual(PricingPeriod.objects.count(), 1)
        self.assertFalse(PricingAuditLog.objects.exists())

    def test_reservation_outside_verified_month_aborts(self):
        self.prepare_legacy_data(
            service_date=date(2026, 12, 22),
        )

        with self.assertRaisesRegex(
            RuntimeError,
            'Reservation history outside verified month',
        ):
            self.run_bootstrap()

        self.assert_no_bootstrap_data()

    def test_system_actor_is_inactive_and_unprivileged(self):
        self.prepare_legacy_data()

        self.run_bootstrap()

        actor = get_user_model().objects.get(
            username=self.bootstrap.SYSTEM_USERNAME,
        )

        self.assertFalse(actor.is_active)
        self.assertFalse(actor.is_staff)
        self.assertFalse(actor.is_superuser)
        self.assertFalse(actor.has_usable_password())
        self.assertEqual(actor.auth_version, 0)
        self.assertFalse(actor.groups.exists())
        self.assertFalse(actor.user_permissions.exists())

        period = PricingPeriod.objects.get()

        self.assertEqual(period.locked_by_id, actor.pk)

    def test_audit_records_verified_prices(self):
        self.prepare_legacy_data()

        self.run_bootstrap()

        period = PricingPeriod.objects.get()
        audit = PricingAuditLog.objects.get()

        self.assertEqual(audit.period_id, period.pk)
        self.assertEqual(audit.actor_id, period.locked_by_id)
        self.assertEqual(audit.action, 'import')
        self.assertEqual(audit.before, {})

        self.assertEqual(
            audit.after,
            MonthlyPricingService.snapshot(period),
        )

        self.assertIn('migration:0029', audit.reason)
        self.assertIn('validated legacy catalog', audit.reason)

    def test_next_month_is_not_created_automatically(self):
        self.prepare_legacy_data()

        self.run_bootstrap()

        self.assertEqual(PricingPeriod.objects.count(), 1)

        self.assertFalse(
            PricingPeriod.objects.filter(
                jalali_year=1405,
                jalali_month=10,
            ).exists()
        )


class MonthlyPricingContractIsolationTests(TestCase):
    def setUp(self):
        self.employee = get_user_model().objects.create_user(
            username='contract-isolation-employee',
            password='test-password',
            must_change_password=False,
        )

        food = Food.objects.create(
            name='Contract isolation food',
            price=150000,
            container_price=10000,
        )

        category = MenuCategory.objects.create(
            name='Contract isolation category',
            slug='contract-isolation-category',
        )

        self.menu = Menu.objects.create(
            date=date(2026, 12, 8),
            food=food,
            category=category,
        )

    def assert_final_contract(self):
        from django.db import IntegrityError

        with self.assertRaises(IntegrityError) as caught, transaction.atomic():
            Reservation.objects.create(
                user=self.employee,
                menu=self.menu,
            )

        self.assertEqual(
            caught.exception.__cause__.sqlstate,
            '23514',
        )

        self.assertIn(
            'Reservation requires a monthly pricing period',
            str(caught.exception),
        )

        self.assertFalse(Reservation.objects.exists())

    def test_legacy_contract_is_restored_after_rollback(self):
        self.assert_final_contract()

        with transaction.atomic():
            use_legacy_pricing_contract()

            reservation = Reservation.objects.create(
                user=self.employee,
                menu=self.menu,
            )

            ReservationItem.objects.create(
                reservation=reservation,
                food_price=160000,
            )

            self.assertEqual(Reservation.objects.count(), 1)

            transaction.set_rollback(True)

        self.assert_final_contract()

    def test_final_contract_remains_active_between_tests(self):
        self.assert_final_contract()


class FinancialIntegrityCommandTests(TransactionTestCase):
    def run_integrity_check(self, **options):
        from django.core.management import call_command

        from io import StringIO

        output = StringIO()

        call_command(
            'verify_financial_integrity',
            stdout=output,
            **options,
        )

        return output.getvalue()

    def test_empty_database_passes(self):
        output = self.run_integrity_check(
            expected_database=connection.settings_dict['NAME'],
        )

        self.assertIn('FINANCIAL_TRIGGERS=17/17', output)
        self.assertIn('PENDING_MIGRATIONS=0', output)
        self.assertIn('FINANCIAL_INTEGRITY=SUCCESS', output)

    def test_valid_financial_history_passes(self):
        from food.tests import prepare_monthly_prices

        employee = get_user_model().objects.create_user(
            username='financial-check-employee',
            must_change_password=False,
        )

        food = Food.objects.create(
            name='Financial check food',
            price=150000,
            container_price=10000,
        )

        category = MenuCategory.objects.create(
            name='Financial check category',
            slug='financial-check-category',
        )

        menu = Menu.objects.create(
            date=date(2026, 12, 8),
            food=food,
            category=category,
            food_price=160000,
        )

        prepare_monthly_prices(menu)

        with transaction.atomic():
            reservation = Reservation.objects.create(
                user=employee,
                menu=menu,
            )

            ReservationItem.objects.create(
                reservation=reservation,
                food_price=160000,
            )

        output = self.run_integrity_check()

        self.assertIn(
            'RESERVATIONS_WITHOUT_LOCKED_PRICES=0',
            output,
        )
        self.assertIn('INVALID_CURRENT_REVISIONS=0', output)
        self.assertIn('FINANCIAL_INTEGRITY=SUCCESS', output)

        self.assertEqual(Reservation.objects.count(), 1)
        self.assertEqual(ReservationItem.objects.count(), 1)

    def test_wrong_database_is_rejected(self):
        from django.core.management.base import CommandError

        with self.assertRaisesRegex(
            CommandError,
            'Unexpected database identity',
        ):
            self.run_integrity_check(
                expected_database='invalid-financial-database',
            )

    def test_wrong_runtime_role_is_rejected(self):
        from django.core.management.base import CommandError

        with connection.cursor() as cursor:
            cursor.execute('SELECT current_user')
            self.assertNotEqual(
                cursor.fetchone()[0],
                'foodesk_runtime',
            )

        with self.assertRaisesRegex(
            CommandError,
            'Unexpected runtime identity',
        ):
            self.run_integrity_check(
                require_runtime_role=True,
            )

    def test_pending_migration_is_rejected(self):
        from django.core.management.base import CommandError
        from django.db.migrations.recorder import MigrationRecorder

        recorder = MigrationRecorder(connection)

        name = '0030_enforce_locked_pricing_period'

        recorder.record_unapplied('food', name)

        try:
            with self.assertRaisesRegex(
                CommandError,
                'Pending database migrations',
            ):
                self.run_integrity_check()
        finally:
            recorder.record_applied('food', name)

    def test_unknown_migration_is_rejected(self):
        from django.core.management.base import CommandError
        from django.db.migrations.recorder import MigrationRecorder

        recorder = MigrationRecorder(connection)

        name = '9999_invalid_financial_test'

        recorder.record_applied('food', name)

        try:
            with self.assertRaisesRegex(
                CommandError,
                'Unknown applied migrations',
            ):
                self.run_integrity_check()
        finally:
            recorder.record_unapplied('food', name)

    def test_disabled_financial_trigger_is_rejected(self):
        from django.core.management.base import CommandError

        with connection.cursor() as cursor:
            cursor.execute("""
                ALTER TABLE public.food_reservation
                DISABLE TRIGGER food_reservation_pricing_period_guard
            """)

        try:
            with self.assertRaisesRegex(
                CommandError,
                'Missing or disabled triggers',
            ):
                self.run_integrity_check()
        finally:
            with connection.cursor() as cursor:
                cursor.execute("""
                    ALTER TABLE public.food_reservation
                    ENABLE TRIGGER food_reservation_pricing_period_guard
                """)

        self.assertIn(
            'FINANCIAL_INTEGRITY=SUCCESS',
            self.run_integrity_check(),
        )

    def test_reservation_without_monthly_prices_is_detected(self):
        from django.core.management.base import CommandError

        from importlib import import_module

        migration = import_module('food.migrations.0030_enforce_locked_pricing_period')

        employee = get_user_model().objects.create_user(
            username='invalid-financial-history',
            must_change_password=False,
        )

        food = Food.objects.create(
            name='Invalid financial history food',
            price=150000,
            container_price=10000,
        )

        category = MenuCategory.objects.create(
            name='Invalid financial history category',
            slug='invalid-financial-history',
        )

        menu = Menu.objects.create(
            date=date(2026, 12, 8),
            food=food,
            category=category,
            food_price=160000,
        )

        with transaction.atomic(), connection.cursor() as cursor:
            cursor.execute(migration.REVERSE_SQL)

            reservation = Reservation.objects.create(
                user=employee,
                menu=menu,
            )

            ReservationItem.objects.create(
                reservation=reservation,
                food_price=160000,
            )

        try:
            with self.assertRaisesRegex(
                CommandError,
                'RESERVATIONS_WITHOUT_LOCKED_PRICES: 1',
            ):
                self.run_integrity_check()
        finally:
            # Restore the original trigger contract after removing
            # the deliberately invalid test fixture through flush.
            from django.core.management import call_command

            call_command(
                'flush',
                interactive=False,
                verbosity=0,
            )

            with connection.cursor() as cursor:
                cursor.execute(migration.FORWARD_SQL)

    def test_financial_queries_run_read_only(self):
        from django.db import DatabaseError

        from unittest.mock import patch

        from food.management.commands import (
            verify_financial_integrity,
        )

        with (
            patch.dict(
                verify_financial_integrity.CHECKS,
                {
                    'FORBIDDEN_WRITE': ('UPDATE public.food_food SET price = price'),
                },
                clear=True,
            ),
            self.assertRaises(DatabaseError) as caught,
        ):
            self.run_integrity_check()

        self.assertEqual(
            caught.exception.__cause__.sqlstate,
            '25006',
        )

        self.assertIn(
            'FINANCIAL_INTEGRITY=SUCCESS',
            self.run_integrity_check(),
        )
