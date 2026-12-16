from django.test import SimpleTestCase

from datetime import date

from food.models import Holiday, Menu
from food.querysets import HolidayQuerySet, MenuQuerySet

START = date(2099, 1, 3)
END = date(2099, 1, 9)


class MenuQuerySetTests(SimpleTestCase):
    def assert_same_query(self, actual, expected):
        self.assertEqual(
            actual.query.sql_with_params(),
            expected.query.sql_with_params(),
        )

    def test_manager_registration(self):
        self.assertIsInstance(
            Menu.objects.all(),
            MenuQuerySet,
        )

    def test_default_manager_is_unfiltered(self):
        self.assert_same_query(
            Menu.objects.all(),
            Menu._base_manager.all(),
        )

    def test_on_date(self):
        self.assert_same_query(
            Menu.objects.on_date(START),
            Menu.objects.filter(date=START),
        )

    def test_between(self):
        self.assert_same_query(
            Menu.objects.between(START, END),
            Menu.objects.filter(date__range=(START, END)),
        )

    def test_chainable_calendar_filters(self):
        self.assert_same_query(
            Menu.objects.filter(category_id=123).between(START, END),
            Menu.objects.filter(category_id=123).filter(
                date__range=(START, END),
            ),
        )


class HolidayQuerySetTests(SimpleTestCase):
    def assert_same_query(self, actual, expected):
        self.assertEqual(
            actual.query.sql_with_params(),
            expected.query.sql_with_params(),
        )

    def test_manager_registration(self):
        self.assertIsInstance(
            Holiday.objects.all(),
            HolidayQuerySet,
        )

    def test_default_manager_is_unfiltered(self):
        self.assert_same_query(
            Holiday.objects.all(),
            Holiday._base_manager.all(),
        )

    def test_active(self):
        self.assert_same_query(
            Holiday.objects.active(),
            Holiday.objects.filter(is_active=True),
        )

    def test_inactive(self):
        self.assert_same_query(
            Holiday.objects.inactive(),
            Holiday.objects.filter(is_active=False),
        )

    def test_on_date(self):
        self.assert_same_query(
            Holiday.objects.on_date(START),
            Holiday.objects.filter(date=START),
        )

    def test_between(self):
        self.assert_same_query(
            Holiday.objects.between(START, END),
            Holiday.objects.filter(date__range=(START, END)),
        )

    def test_active_date(self):
        self.assert_same_query(
            Holiday.objects.active().on_date(START),
            Holiday.objects.filter(is_active=True).filter(date=START),
        )

    def test_active_range(self):
        self.assert_same_query(
            Holiday.objects.between(START, END).active(),
            Holiday.objects.filter(date__range=(START, END)).filter(
                is_active=True,
            ),
        )

    def test_inactive_date(self):
        self.assert_same_query(
            Holiday.objects.inactive().on_date(START),
            Holiday.objects.filter(is_active=False).filter(date=START),
        )
