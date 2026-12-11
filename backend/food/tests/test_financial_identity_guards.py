from django.contrib.auth import get_user_model
from django.db import IntegrityError, transaction
from django.test import TestCase

from datetime import timedelta

from common.jalali import parse_jalali_date
from food.models import Food, Menu, MenuCategory, MenuStatus, Reservation, ReservationItem
from food.tests import prepare_monthly_prices


class FinancialIdentityGuardTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        user_model = get_user_model()

        cls.employee = user_model.objects.create_user(
            username='financial-identity-employee',
            password='test-password',
            must_change_password=False,
        )

        cls.other_employee = user_model.objects.create_user(
            username='financial-identity-other',
            password='test-password',
            must_change_password=False,
        )

        cls.food = Food.objects.create(
            name='Financial identity food',
            price=150000,
            container_price=10000,
        )

        cls.other_food = Food.objects.create(
            name='Financial identity other food',
            price=200000,
            container_price=10000,
        )

        cls.category = MenuCategory.objects.create(
            name='Financial category',
            slug='financial-category',
        )

        cls.other_category = MenuCategory.objects.create(
            name='Financial other category',
            slug='financial-other-category',
        )

        cls.menu = Menu.objects.create(
            date=parse_jalali_date('1405/09/20'),
            category=cls.category,
            food=cls.food,
        )

        cls.other_menu = Menu.objects.create(
            date=parse_jalali_date('1405/10/01'),
            category=cls.category,
            food=cls.other_food,
        )

        prepare_monthly_prices(cls.menu)
        cls.reservation = Reservation.objects.create(
            user=cls.employee,
            menu=cls.menu,
        )

        ReservationItem.objects.create(
            reservation=cls.reservation,
            food_price=160000,
        )

    def assert_rejected(self, operation):
        with self.assertRaises(IntegrityError) as caught, transaction.atomic():
            operation()

        self.assertEqual(
            caught.exception.__cause__.sqlstate,
            '23514',
        )

    def test_reserved_menu_date_cannot_change(self):
        self.assert_rejected(
            lambda: Menu.objects.filter(
                pk=self.menu.pk,
            ).update(date=self.menu.date + timedelta(days=1))
        )

        self.menu.refresh_from_db()

        self.assertEqual(
            self.menu.date,
            parse_jalali_date('1405/09/20'),
        )

    def test_reserved_menu_food_cannot_change(self):
        self.assert_rejected(
            lambda: Menu.objects.filter(
                pk=self.menu.pk,
            ).update(food=self.other_food)
        )

    def test_reserved_menu_category_cannot_change(self):
        self.assert_rejected(
            lambda: Menu.objects.filter(
                pk=self.menu.pk,
            ).update(category=self.other_category)
        )

    def test_cancelled_reservation_protects_menu_identity(self):
        with transaction.atomic():
            self.reservation.items.filter(
                is_current=True,
            ).update(is_current=False)

            ReservationItem.objects.create(
                reservation=self.reservation,
                food_price=160000,
                is_cancelled=True,
            )

            Reservation.objects.filter(
                pk=self.reservation.pk,
            ).update(status=Reservation.Status.CANCELLED)

        self.assert_rejected(
            lambda: Menu.objects.filter(
                pk=self.menu.pk,
            ).update(date=self.menu.date + timedelta(days=1))
        )

    def test_reservation_cannot_move_to_another_menu(self):
        self.assert_rejected(
            lambda: Reservation.objects.filter(
                pk=self.reservation.pk,
            ).update(menu=self.other_menu)
        )

    def test_reservation_cannot_move_to_another_user(self):
        self.assert_rejected(
            lambda: Reservation.objects.filter(
                pk=self.reservation.pk,
            ).update(user=self.other_employee)
        )

    def test_unreserved_menu_identity_can_change(self):
        Menu.objects.filter(
            pk=self.other_menu.pk,
        ).update(
            food=self.food,
            category=self.other_category,
            date=self.other_menu.date + timedelta(days=1),
        )

        self.other_menu.refresh_from_db()

        self.assertEqual(self.other_menu.food_id, self.food.pk)
        self.assertEqual(
            self.other_menu.category_id,
            self.other_category.pk,
        )
        self.assertEqual(
            self.other_menu.date,
            parse_jalali_date('1405/10/02'),
        )

    def test_status_changes_remain_allowed(self):
        with transaction.atomic():
            self.reservation.items.filter(
                is_current=True,
            ).update(is_current=False)

            ReservationItem.objects.create(
                reservation=self.reservation,
                food_price=160000,
                is_cancelled=True,
            )

            Reservation.objects.filter(
                pk=self.reservation.pk,
            ).update(status=Reservation.Status.CANCELLED)

        Menu.objects.filter(
            pk=self.menu.pk,
        ).update(status=MenuStatus.CANCELLED)

        self.reservation.refresh_from_db()
        self.menu.refresh_from_db()

        self.assertEqual(
            self.reservation.status,
            Reservation.Status.CANCELLED,
        )

        self.assertEqual(
            self.menu.status,
            MenuStatus.CANCELLED,
        )
