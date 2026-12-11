from rest_framework.test import APIClient

from django.test import TestCase
from django.urls import reverse

from datetime import date

from core.models import Building, CustomUser
from food.models import (
    Drink,
    Food,
    Menu,
    MenuCategory,
    Reservation,
    ReservationDrinkItem,
    ReservationItem,
    ReservationSideItem,
    Side,
)
from food.selectors.reservations import (
    user_reservation_history,
    user_reservations,
)
from food.serializers.reservations import ReservationSerializer
from food.services import revise_reservation
from food.tests import prepare_monthly_prices

DAY = date(2099, 1, 5)


class HistoryQueryPerformanceTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.owner = CustomUser.objects.create_user(
            username='history-performance-owner',
        )

        cls.other = CustomUser.objects.create_user(
            username='history-performance-other',
        )

        cls.empty_user = CustomUser.objects.create_user(
            username='history-performance-empty',
        )

        cls.building = Building.objects.create(number='2101')

        cls.owner.profile.building = cls.building
        cls.owner.profile.save(update_fields=('building',))

        cls.food = Food.objects.create(
            name='History food',
            price=100000,
            container_price=10000,
        )

        cls.side = Side.objects.create(
            name='History side',
            price=20000,
        )

        cls.drink = Drink.objects.create(
            name='History drink',
            price=10000,
        )

        cls.reservation_ids = []

        for index in range(10):
            category = MenuCategory.objects.create(
                name=f'History performance {index}',
                slug=f'history-performance-{index}',
            )

            menu = Menu.objects.create(
                date=DAY,
                category=category,
                food=cls.food,
            )

            if index == 0:
                prepare_monthly_prices(menu)
                cls.first_menu = menu

            reservation = Reservation.objects.create(
                user=cls.owner,
                menu=menu,
            )

            previous = cls.create_revision(
                reservation,
                food_quantity=1,
            )

            previous.is_current = False
            previous.save(
                update_fields=('is_current', 'datetime_modified'),
            )

            cls.create_revision(
                reservation,
                food_quantity=2,
            )

            cls.reservation_ids.append(reservation.pk)

        cls.other_reservation = Reservation.objects.create(
            user=cls.other,
            menu=cls.first_menu,
        )

        cls.create_revision(
            cls.other_reservation,
            food_quantity=1,
        )

    @classmethod
    def create_revision(cls, reservation, *, food_quantity):
        item = ReservationItem.objects.create(
            reservation=reservation,
            building=cls.building,
            building_number_snapshot=cls.building.number,
            food_price=110000,
            food_quantity=food_quantity,
            is_sealed=False,
        )

        ReservationSideItem.objects.create(
            reservation_item=item,
            side=cls.side,
            quantity=2,
            unit_price=20000,
        )

        ReservationDrinkItem.objects.create(
            reservation_item=item,
            drink=cls.drink,
            quantity=1,
            unit_price=10000,
        )

        item.is_sealed = True
        item.save(update_fields=('is_sealed',))

        return item

    def setUp(self):
        self.client = APIClient()
        self.client.force_authenticate(user=self.owner)

    def test_projection_matches_original_serializer(self):
        expected = ReservationSerializer(
            user_reservations(self.owner).order_by('pk'),
            many=True,
        ).data

        actual = ReservationSerializer(
            user_reservation_history(self.owner).order_by('pk'),
            many=True,
        ).data

        self.assertEqual(actual, expected)

        for reservation in actual:
            self.assertEqual(reservation['total_price'], 270000)
            self.assertEqual(len(reservation['history']), 2)

            self.assertEqual(
                reservation['current_item']['total_price'],
                270000,
            )

            self.assertEqual(
                reservation['history'][1]['total_price'],
                160000,
            )

    def test_one_and_ten_reservations_use_four_queries(self):
        for size in (1, 10):
            with self.subTest(size=size), self.assertNumQueries(4):
                result = ReservationSerializer(
                    user_reservation_history(self.owner).filter(pk__in=self.reservation_ids[:size]).order_by('pk'),
                    many=True,
                ).data

                self.assertEqual(len(result), size)

    def test_prefetched_serialization_uses_zero_queries(self):
        reservations = list(
            user_reservation_history(self.owner),
        )

        with self.assertNumQueries(0):
            result = ReservationSerializer(
                reservations,
                many=True,
            ).data

            self.assertEqual(len(result), 10)

    def test_list_matches_original_serializer(self):
        expected = ReservationSerializer(
            user_reservations(self.owner),
            many=True,
        ).data

        response = self.client.get(
            reverse('reservation-list'),
        )

        self.assertEqual(response.status_code, 200)

        self.assertEqual(
            sorted(response.json(), key=lambda row: row['id']),
            sorted(expected, key=lambda row: row['id']),
        )

    def test_retrieve_matches_original_serializer(self):
        pk = self.reservation_ids[0]

        original = user_reservations(self.owner).get(pk=pk)

        expected = ReservationSerializer(original).data

        response = self.client.get(
            reverse('reservation-detail', kwargs={'pk': pk}),
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), expected)

    def test_other_user_reservation_is_not_exposed(self):
        response = self.client.get(
            reverse(
                'reservation-detail',
                kwargs={'pk': self.other_reservation.pk},
            ),
        )

        self.assertEqual(response.status_code, 404)

        result = self.client.get(
            reverse('reservation-list'),
        ).json()

        self.assertNotIn(
            self.other_reservation.pk,
            {row['id'] for row in result},
        )

    def test_empty_history(self):
        self.client.force_authenticate(user=self.empty_user)

        response = self.client.get(
            reverse('reservation-list'),
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), [])

    def test_missing_current_projection_matches_model(self):
        reservation = user_reservation_history(
            self.owner,
        ).get(pk=self.reservation_ids[0])

        # Exercise the defensive serialization behavior in memory.
        # Do not create an invalid financial database state.
        reservation.history_read_items = []

        with self.assertNumQueries(0):
            result = ReservationSerializer(reservation).data

        self.assertIsNone(result['current_item'])
        self.assertEqual(result['history'], [])
        self.assertEqual(result['total_price'], 0)

    def test_cancelled_reservation_matches_fresh_serialization(self):
        reservation = Reservation.objects.get(
            pk=self.reservation_ids[0],
        )

        revise_reservation(
            reservation,
            {},
            cancelled=True,
            cutoff_hour=10,
        )

        original = user_reservations(self.owner).get(
            pk=reservation.pk,
        )

        optimized = user_reservation_history(self.owner).get(
            pk=reservation.pk,
        )

        expected = ReservationSerializer(original).data

        with self.assertNumQueries(0):
            actual = ReservationSerializer(optimized).data

        self.assertEqual(actual, expected)

        self.assertEqual(
            actual['status'],
            Reservation.Status.CANCELLED,
        )

        self.assertEqual(actual['total_price'], 0)
        self.assertTrue(actual['current_item']['is_cancelled'])
        self.assertEqual(len(actual['history']), 3)
