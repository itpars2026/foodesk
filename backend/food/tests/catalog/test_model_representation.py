from django.contrib.auth import get_user_model
from django.test import SimpleTestCase

from datetime import date

from food.models import (
    Food,
    Holiday,
    Menu,
    MenuCategory,
    Reservation,
    ReservationItem,
)


class JalaliModelRepresentationTests(SimpleTestCase):
    def setUp(self):
        self.service_date = date(2026, 12, 11)

        self.food = Food(name='Test food')

        self.category = MenuCategory(
            name='Test category',
        )

        self.menu = Menu(
            date=self.service_date,
            food=self.food,
            category=self.category,
        )

        self.user = get_user_model()(
            username='test-user',
        )

        self.reservation = Reservation(
            user=self.user,
            menu=self.menu,
        )

    def test_menu_representation(self):
        self.assertEqual(
            str(self.menu),
            '1405/09/20 [Test category]: Test food',
        )

    def test_reservation_representation(self):
        self.assertEqual(
            str(self.reservation),
            'test-user - 1405/09/20',
        )

    def test_reservation_item_representation(self):
        item = ReservationItem(
            pk=123,
            reservation=self.reservation,
        )

        self.assertEqual(
            str(item),
            'test-user - 1405/09/20 (revision 123)',
        )

    def test_holiday_representation(self):
        holiday = Holiday(
            date=self.service_date,
            description='Test holiday',
        )

        self.assertEqual(
            str(holiday),
            '1405/09/20 - Test holiday',
        )

    def test_gregorian_model_date_is_preserved(self):
        str(self.menu)
        str(self.reservation)

        self.assertEqual(
            self.menu.date,
            date(2026, 12, 11),
        )

        self.assertEqual(
            self.reservation.menu.date.isoformat(),
            '2026-12-11',
        )

    def test_unsaved_menu_without_date(self):
        self.menu.date = None

        self.assertEqual(
            str(self.menu),
            'None [Test category]: Test food',
        )

    def test_unsaved_holiday_without_date(self):
        holiday = Holiday(
            description='Test holiday',
        )

        self.assertEqual(
            str(holiday),
            'None - Test holiday',
        )

    def test_jalali_new_year_representation(self):
        self.menu.date = date(2026, 3, 21)

        self.assertEqual(
            str(self.menu),
            '1405/01/01 [Test category]: Test food',
        )
