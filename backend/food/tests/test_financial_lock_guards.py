from django.contrib.auth import get_user_model
from django.db import IntegrityError, connection, transaction
from django.db.models.deletion import ProtectedError
from django.test import TestCase
from django.utils import timezone

from datetime import date

from food.models import Food, FoodPrice, Menu, MenuCategory, MenuStatus, PricingPeriod, Reservation, ReservationItem
from food.tests import prepare_monthly_prices


class FinancialLockGuardTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.actor = get_user_model().objects.create_user(
            username='financial-lock-admin',
            password='test-only-password',
            is_superuser=True,
            is_staff=True,
            must_change_password=False,
        )

        cls.employee = get_user_model().objects.create_user(
            username='financial-lock-employee',
            password='test-only-password',
            must_change_password=False,
        )

        cls.food = Food.objects.create(
            name='Financial lock food',
            price=150000,
            container_price=10000,
        )

        cls.category = MenuCategory.objects.create(
            name='Financial lock category',
            slug='financial-lock-category',
        )

        cls.period = PricingPeriod.objects.create(
            jalali_year=1405,
            jalali_month=9,
        )

        FoodPrice.objects.create(
            period=cls.period,
            food=cls.food,
            price=cls.food.price,
            container_price=cls.food.container_price,
        )

        cls.period.is_locked = True
        cls.period.locked_at = timezone.now()
        cls.period.locked_by = cls.actor

        cls.period.save(
            update_fields=(
                'is_locked',
                'locked_at',
                'locked_by',
            ),
        )

    def create_reservation(self, service_date, *, cancelled=False):
        menu = Menu.objects.create(
            date=service_date,
            food=self.food,
            category=self.category,
        )

        if not (self.period.gregorian_start <= service_date < self.period.gregorian_end_exclusive):
            prepare_monthly_prices(menu)

        reservation = Reservation.objects.create(
            user=self.employee,
            menu=menu,
        )

        if cancelled:
            Reservation.objects.filter(
                pk=reservation.pk,
            ).update(
                status=MenuStatus.CANCELLED,
            )

            reservation.refresh_from_db()

        ReservationItem.objects.create(
            reservation=reservation,
            food_price=160000,
            is_cancelled=cancelled,
        )

        return reservation

    def unlock(self, period=None):
        period = period if period is not None else self.period

        return PricingPeriod.objects.filter(
            pk=period.pk,
        ).update(
            is_locked=False,
            locked_at=None,
            locked_by=None,
        )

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

    def assert_period_locked(self):
        self.period.refresh_from_db()

        self.assertTrue(self.period.is_locked)
        self.assertIsNotNone(self.period.locked_at)
        self.assertEqual(
            self.period.locked_by_id,
            self.actor.pk,
        )

    def test_active_reservation_prevents_database_unlock(self):
        self.create_reservation(date(2026, 12, 8))

        self.assert_rejected(
            self.unlock,
            'Pricing period has reservation history',
        )

        self.assert_period_locked()

    def test_cancelled_reservation_prevents_database_unlock(self):
        self.create_reservation(
            date(2026, 12, 8),
            cancelled=True,
        )

        self.assert_rejected(
            self.unlock,
            'Pricing period has reservation history',
        )

        self.assert_period_locked()

    def test_direct_sql_unlock_is_rejected(self):
        self.create_reservation(date(2026, 12, 8))

        def operation():
            with connection.cursor() as cursor:
                cursor.execute(
                    """
                    UPDATE public.food_pricingperiod
                    SET is_locked = FALSE,
                        locked_at = NULL,
                        locked_by_id = NULL
                    WHERE id = %s
                    """,
                    [self.period.pk],
                )

        self.assert_rejected(
            operation,
            'Pricing period has reservation history',
        )

        self.assert_period_locked()

    def test_first_day_is_included_in_period(self):
        self.create_reservation(date(2026, 11, 22))

        self.assert_rejected(
            self.unlock,
            'Pricing period has reservation history',
        )

        self.assert_period_locked()

    def test_last_day_is_included_in_period(self):
        self.create_reservation(date(2026, 12, 21))

        self.assert_rejected(
            self.unlock,
            'Pricing period has reservation history',
        )

        self.assert_period_locked()

    def test_exclusive_end_does_not_block_previous_month_unlock(self):
        self.create_reservation(date(2026, 12, 22))

        self.assertEqual(self.unlock(), 1)

        self.period.refresh_from_db()

        self.assertFalse(self.period.is_locked)
        self.assertIsNone(self.period.locked_at)
        self.assertIsNone(self.period.locked_by_id)

    def test_day_before_start_does_not_block_unlock(self):
        self.create_reservation(date(2026, 11, 21))

        self.assertEqual(self.unlock(), 1)

        self.period.refresh_from_db()

        self.assertFalse(self.period.is_locked)

    def test_unused_period_can_be_unlocked(self):
        self.assertEqual(self.unlock(), 1)

        self.period.refresh_from_db()

        self.assertFalse(self.period.is_locked)

    def test_active_reservation_cannot_be_physically_deleted(self):
        reservation = self.create_reservation(
            date(2026, 12, 8),
        )

        with self.assertRaises(ProtectedError):
            reservation.delete()

        self.assert_rejected(
            lambda: self._delete_reservation_sql(reservation.pk),
            'Reservation history cannot be physically deleted',
        )

        self.assertTrue(
            Reservation.objects.filter(
                pk=reservation.pk,
            ).exists()
        )

    def test_cancelled_reservation_cannot_be_physically_deleted(self):
        reservation = self.create_reservation(
            date(2026, 12, 8),
            cancelled=True,
        )

        with self.assertRaises(ProtectedError):
            Reservation.objects.filter(pk=reservation.pk).delete()

        self.assert_rejected(
            lambda: self._delete_reservation_sql(reservation.pk),
            'Reservation history cannot be physically deleted',
        )

        reservation.refresh_from_db()

        self.assertEqual(
            reservation.status,
            MenuStatus.CANCELLED,
        )

    def test_direct_sql_reservation_delete_is_rejected(self):
        reservation = self.create_reservation(
            date(2026, 12, 8),
        )

        def operation():
            with connection.cursor() as cursor:
                cursor.execute(
                    """
                    DELETE FROM public.food_reservation
                    WHERE id = %s
                    """,
                    [reservation.pk],
                )

        self.assert_rejected(
            operation,
            'Reservation history cannot be physically deleted',
        )

        self.assertTrue(
            Reservation.objects.filter(
                pk=reservation.pk,
            ).exists()
        )

    def test_locked_period_with_reservation_cannot_be_deleted(self):
        self.create_reservation(date(2026, 12, 8))

        def operation():
            with connection.cursor() as cursor:
                cursor.execute(
                    'DELETE FROM public.food_pricingperiod WHERE id = %s',
                    [self.period.pk],
                )

        self.assert_rejected(
            operation,
            'Pricing period has reservation history',
        )

        self.assert_period_locked()
        self.assertEqual(Reservation.objects.count(), 1)

    def test_unused_draft_period_can_be_deleted(self):
        period = PricingPeriod.objects.create(
            jalali_year=1405,
            jalali_month=10,
        )

        period_id = period.pk

        period.delete()

        self.assertFalse(
            PricingPeriod.objects.filter(
                pk=period_id,
            ).exists()
        )

    def test_logical_cancellation_remains_allowed(self):
        reservation = self.create_reservation(
            date(2026, 12, 8),
        )

        with transaction.atomic():
            reservation.items.filter(
                is_current=True,
            ).update(is_current=False)

            ReservationItem.objects.create(
                reservation=reservation,
                food_price=160000,
                is_cancelled=True,
            )

            self.assertEqual(
                Reservation.objects.filter(
                    pk=reservation.pk,
                ).update(
                    status=MenuStatus.CANCELLED,
                ),
                1,
            )

        reservation.refresh_from_db()

        self.assertEqual(
            reservation.status,
            MenuStatus.CANCELLED,
        )

        self.assert_rejected(
            self.unlock,
            'Pricing period has reservation history',
        )

    def test_unrelated_catalog_prices_remain_editable(self):
        self.create_reservation(date(2026, 12, 8))

        Food.objects.filter(pk=self.food.pk).update(
            price=200000,
            container_price=12000,
        )

        self.food.refresh_from_db()

        self.assertEqual(self.food.total_price, 212000)

        self.assert_period_locked()

    def test_failed_delete_cannot_remove_unlock_protection(self):
        reservation = self.create_reservation(
            date(2026, 12, 8),
        )

        with self.assertRaises(ProtectedError):
            reservation.delete()

        self.assert_rejected(
            lambda: self._delete_reservation_sql(reservation.pk),
            'Reservation history cannot be physically deleted',
        )

        self.assert_rejected(
            self.unlock,
            'Pricing period has reservation history',
        )

        self.assert_period_locked()

    @staticmethod
    def _delete_reservation_sql(reservation_id: int) -> None:
        with connection.cursor() as cursor:
            cursor.execute(
                'DELETE FROM food_reservation WHERE id = %s',
                [reservation_id],
            )

    def test_missing_period_rejects_reservation(self):
        menu = Menu.objects.create(
            date=date(2027, 1, 21),
            food=self.food,
            category=self.category,
        )

        self.assert_rejected(
            lambda: Reservation.objects.create(
                user=self.employee,
                menu=menu,
            ),
            'Reservation requires a monthly pricing period',
        )

        self.assertFalse(Reservation.objects.exists())

    def test_draft_period_rejects_reservation(self):
        self.assertEqual(self.unlock(), 1)

        menu = Menu.objects.create(
            date=date(2026, 12, 8),
            food=self.food,
            category=self.category,
        )

        self.assert_rejected(
            lambda: Reservation.objects.create(
                user=self.employee,
                menu=menu,
            ),
            'Reservation requires a locked pricing period',
        )

        self.assertFalse(Reservation.objects.exists())

    def test_missing_monthly_food_price_rejects_reservation(self):
        unpriced = Food.objects.create(
            name='Unpriced financial guard food',
            price=100000,
            container_price=10000,
        )

        menu = Menu.objects.create(
            date=date(2026, 12, 8),
            food=unpriced,
            category=self.category,
        )

        self.assert_rejected(
            lambda: Reservation.objects.create(
                user=self.employee,
                menu=menu,
            ),
            'Reservation requires a monthly food price',
        )

        self.assertFalse(Reservation.objects.exists())

    def test_zero_monthly_food_price_allows_reservation(self):
        self.assertEqual(self.unlock(), 1)

        FoodPrice.objects.filter(
            period=self.period,
            food=self.food,
        ).update(
            price=0,
            container_price=0,
        )

        PricingPeriod.objects.filter(
            pk=self.period.pk,
        ).update(
            is_locked=True,
            locked_at=timezone.now(),
            locked_by=self.actor,
        )

        menu = Menu.objects.create(
            date=date(2026, 12, 8),
            food=self.food,
            category=self.category,
        )

        with transaction.atomic():
            reservation = Reservation.objects.create(
                user=self.employee,
                menu=menu,
            )

            ReservationItem.objects.create(
                reservation=reservation,
                food_price=0,
            )

        self.assertEqual(reservation.total_price, 0)
        self.assertEqual(
            reservation.current_item.food_price,
            0,
        )

        self.assertEqual(Reservation.objects.count(), 1)
