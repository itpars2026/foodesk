from django.test import SimpleTestCase

from datetime import date

from food.models import Reservation, ReservationItem
from food.querysets import ReservationItemQuerySet, ReservationQuerySet


class ReservationQuerySetTests(SimpleTestCase):
    def assert_same_query(self, actual, expected):
        self.assertEqual(
            actual.query.sql_with_params(),
            expected.query.sql_with_params(),
        )

    def test_manager_registration(self):
        self.assertIsInstance(
            Reservation.objects.all(),
            ReservationQuerySet,
        )

    def test_default_manager_is_unfiltered(self):
        self.assert_same_query(
            Reservation.objects.all(),
            Reservation._base_manager.all(),
        )

    def test_reserved_filter(self):
        self.assert_same_query(
            Reservation.objects.reserved(),
            Reservation.objects.filter(
                status=Reservation.Status.RESERVED,
            ),
        )

    def test_cancelled_filter(self):
        self.assert_same_query(
            Reservation.objects.cancelled(),
            Reservation.objects.filter(
                status=Reservation.Status.CANCELLED,
            ),
        )

    def test_for_user_filter(self):
        self.assert_same_query(
            Reservation.objects.for_user(123),
            Reservation.objects.filter(user=123),
        )

    def test_on_date_filter(self):
        day = date(2099, 1, 5)

        self.assert_same_query(
            Reservation.objects.on_date(day),
            Reservation.objects.filter(menu__date=day),
        )

    def test_chainable_filters(self):
        day = date(2099, 1, 5)

        self.assert_same_query(
            Reservation.objects.for_user(123).on_date(day).reserved(),
            Reservation.objects.filter(user=123).filter(menu__date=day).filter(status=Reservation.Status.RESERVED),
        )


class ReservationItemQuerySetTests(SimpleTestCase):
    def assert_same_query(self, actual, expected):
        self.assertEqual(
            actual.query.sql_with_params(),
            expected.query.sql_with_params(),
        )

    def test_manager_registration(self):
        self.assertIsInstance(
            ReservationItem.objects.all(),
            ReservationItemQuerySet,
        )

    def test_default_manager_is_unfiltered(self):
        self.assert_same_query(
            ReservationItem.objects.all(),
            ReservationItem._base_manager.all(),
        )

    def test_current_filter(self):
        self.assert_same_query(
            ReservationItem.objects.current(),
            ReservationItem.objects.filter(is_current=True),
        )

    def test_historical_filter(self):
        self.assert_same_query(
            ReservationItem.objects.historical(),
            ReservationItem.objects.filter(is_current=False),
        )

    def test_cancelled_filter(self):
        self.assert_same_query(
            ReservationItem.objects.cancelled(),
            ReservationItem.objects.filter(is_cancelled=True),
        )

    def test_not_cancelled_filter(self):
        self.assert_same_query(
            ReservationItem.objects.not_cancelled(),
            ReservationItem.objects.filter(is_cancelled=False),
        )

    def test_active_filter(self):
        self.assert_same_query(
            ReservationItem.objects.active(),
            ReservationItem.objects.filter(is_current=True).filter(
                is_cancelled=False,
            ),
        )

    def test_current_and_active_are_not_equivalent(self):
        self.assertNotEqual(
            ReservationItem.objects.current().query.sql_with_params(),
            ReservationItem.objects.active().query.sql_with_params(),
        )

    def test_cancelled_current_revision(self):
        self.assert_same_query(
            ReservationItem.objects.current().cancelled(),
            ReservationItem.objects.filter(is_current=True).filter(
                is_cancelled=True,
            ),
        )

    def test_reverse_related_manager(self):
        reservation = Reservation(pk=123)

        self.assertIsInstance(
            reservation.items.all(),
            ReservationItemQuerySet,
        )

        self.assert_same_query(
            reservation.items.current(),
            reservation.items.filter(is_current=True),
        )

    def test_reverse_related_active_filter(self):
        reservation = Reservation(pk=123)

        self.assert_same_query(
            reservation.items.active(),
            reservation.items.filter(is_current=True).filter(
                is_cancelled=False,
            ),
        )
