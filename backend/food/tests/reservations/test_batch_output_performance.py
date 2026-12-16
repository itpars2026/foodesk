from rest_framework.test import APIClient

from django.db import connection
from django.test import TestCase
from django.test.utils import CaptureQueriesContext
from django.urls import reverse
from django.utils import timezone

from datetime import date, datetime
from unittest.mock import patch

from core.models import Building, CustomUser
from food.models import (
    Drink,
    Food,
    Menu,
    MenuCategory,
    Reservation,
    ReservationItem,
    Side,
)
from food.selectors.reservations import (
    created_reservations_for_response,
    user_reservation_history,
)
from food.serializers.reservations import (
    ReservationBatchInputSerializer,
    ReservationSerializer,
)
from food.services import create_reservations, revise_reservation
from food.tests import prepare_monthly_prices

DAY = date(2099, 1, 5)


class BatchOutputPerformanceTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.building = Building.objects.create(number='2101')

        cls.food = Food.objects.create(
            name='Batch output food',
            price=100000,
            container_price=10000,
        )

        cls.side = Side.objects.create(
            name='Batch output side',
            price=20000,
        )

        cls.second_side = Side.objects.create(
            name='Batch output second side',
            price=15000,
        )

        cls.drink = Drink.objects.create(
            name='Batch output drink',
            price=10000,
        )

        cls.second_drink = Drink.objects.create(
            name='Batch output second drink',
            price=8000,
        )

        cls.menus = []

        for index in range(100):
            category = MenuCategory.objects.create(
                name=f'Batch output {index}',
                slug=f'batch-output-{index}',
                sort_order=index,
            )

            cls.menus.append(
                Menu.objects.create(
                    date=DAY,
                    food=cls.food,
                    category=category,
                ),
            )

        prepare_monthly_prices(*cls.menus)

    def setUp(self):
        self.client = APIClient()

        self.now = timezone.make_aware(
            datetime(2099, 1, 1, 8),
            timezone.get_default_timezone(),
        )

    def make_user(self, label):
        return CustomUser.objects.create_user(
            username=f'out-{label}',
            must_change_password=False,
        )

    def payload(self, size, mode, *, offset=0):
        rows = []

        for menu in reversed(self.menus[offset : offset + size]):
            row = {
                'menu': menu.pk,
                'building': self.building.pk,
                'food_quantity': 2,
            }

            if mode == 'legacy':
                row.update(
                    {
                        'side': self.side.pk,
                        'side_quantity': 2,
                        'drink': self.drink.pk,
                        'drink_quantity': 1,
                    },
                )

            elif mode == 'multiselect':
                row.update(
                    {
                        'sides': [
                            {'side': self.side.pk, 'quantity': 2},
                            {'side': self.second_side.pk, 'quantity': 1},
                        ],
                        'drinks': [
                            {'drink': self.drink.pk, 'quantity': 1},
                            {'drink': self.second_drink.pk, 'quantity': 2},
                        ],
                    },
                )

            elif mode != 'food_only':
                raise AssertionError(mode)

            rows.append(row)

        return {'reservations': rows}

    def create(self, user, size, mode, *, offset=0):
        serializer = ReservationBatchInputSerializer(
            data=self.payload(size, mode, offset=offset),
        )

        serializer.is_valid(raise_exception=True)

        with patch(
            'food.services.deadlines._local_now',
            return_value=self.now,
        ):
            return create_reservations(
                user,
                serializer.validated_data['reservations'],
                cutoff_hour=10,
            )

    def assert_output_scaling(self, mode):
        expected_total = {
            'food_only': 220000,
            'legacy': 270000,
            'multiselect': 301000,
        }[mode]

        for size in (1, 6, 12, 30, 100):
            with self.subTest(mode=mode, size=size):
                user = self.make_user(f'{mode}-{size}')
                reservations = self.create(user, size, mode)

                with self.assertNumQueries(4):
                    loaded = created_reservations_for_response(
                        user,
                        reservations,
                    )

                with self.assertNumQueries(0):
                    actual = ReservationSerializer(
                        loaded,
                        many=True,
                    ).data

                self.assertEqual(len(actual), size)

                self.assertEqual(
                    [row['id'] for row in actual],
                    [reservation.pk for reservation in reservations],
                )

                self.assertTrue(
                    all(row['total_price'] == expected_total for row in actual),
                )

                self.assertTrue(
                    all(len(row['history']) == 1 and row['current_item'] == row['history'][0] for row in actual),
                )

    def test_food_only_output_uses_four_queries(self):
        self.assert_output_scaling('food_only')

    def test_legacy_output_uses_four_queries(self):
        self.assert_output_scaling('legacy')

    def test_multiselect_output_uses_four_queries(self):
        self.assert_output_scaling('multiselect')

    def test_output_matches_original_serializer_in_all_modes(self):
        for mode in ('food_only', 'legacy', 'multiselect'):
            with self.subTest(mode=mode):
                user = self.make_user(f'eq-{mode}')
                reservations = self.create(user, 3, mode)

                expected = ReservationSerializer(
                    reservations,
                    many=True,
                ).data

                with self.assertNumQueries(4):
                    actual = ReservationSerializer(
                        created_reservations_for_response(
                            user,
                            reservations,
                        ),
                        many=True,
                    ).data

                self.assertEqual(actual, expected)

    def test_request_order_is_preserved(self):
        user = self.make_user('order')

        reservations = self.create(user, 6, 'multiselect')

        requested = [reservations[index] for index in (3, 0, 5, 1, 4, 2)]

        loaded = created_reservations_for_response(
            user,
            requested,
        )

        self.assertEqual(
            [reservation.pk for reservation in loaded],
            [reservation.pk for reservation in requested],
        )

    def test_only_created_reservations_are_loaded(self):
        user = self.make_user('scope')
        other = self.make_user('other')

        earlier = self.create(
            user,
            1,
            'legacy',
            offset=0,
        )[0]

        foreign = self.create(
            other,
            1,
            'multiselect',
            offset=1,
        )[0]

        created = self.create(
            user,
            3,
            'multiselect',
            offset=2,
        )

        with self.assertNumQueries(4):
            loaded = created_reservations_for_response(
                user,
                created,
            )

        loaded_ids = {row.pk for row in loaded}

        self.assertEqual(
            loaded_ids,
            {row.pk for row in created},
        )

        self.assertNotIn(earlier.pk, loaded_ids)
        self.assertNotIn(foreign.pk, loaded_ids)

        self.assertEqual(
            sum(len(row.history_read_items) for row in loaded),
            3,
        )

    def test_foreign_reservation_is_not_returned(self):
        owner = self.make_user('owner')
        other = self.make_user('foreign')

        foreign = self.create(
            other,
            1,
            'food_only',
        )[0]

        with self.assertRaises(KeyError):
            created_reservations_for_response(
                owner,
                [foreign],
            )

    def test_empty_output_requires_no_queries(self):
        user = self.make_user('empty')

        with self.assertNumQueries(0):
            loaded = created_reservations_for_response(
                user,
                [],
            )

        self.assertEqual(loaded, [])

    def test_output_uses_only_read_queries(self):
        user = self.make_user('readonly')

        reservations = self.create(
            user,
            6,
            'multiselect',
        )

        with CaptureQueriesContext(connection) as captured:
            loaded = created_reservations_for_response(
                user,
                reservations,
            )

            result = ReservationSerializer(
                loaded,
                many=True,
            ).data

        self.assertEqual(len(result), 6)
        self.assertEqual(len(captured), 4)

        for query in captured.captured_queries:
            sql = query['sql'].upper().strip()

            self.assertTrue(sql.startswith('SELECT'))
            self.assertNotIn('FOR UPDATE', sql)

    def test_output_does_not_modify_financial_snapshots(self):
        user = self.make_user('financial')

        reservations = self.create(
            user,
            3,
            'multiselect',
        )

        snapshots = ReservationItem.objects.filter(
            reservation__user=user,
        ).order_by('pk')

        before = list(snapshots.values())

        loaded = created_reservations_for_response(
            user,
            reservations,
        )

        with self.assertNumQueries(0):
            result = ReservationSerializer(
                loaded,
                many=True,
            ).data

        self.assertEqual(len(result), 3)

        after = list(snapshots.values())

        self.assertEqual(before, after)

        self.assertEqual(len(after), 3)

        self.assertTrue(
            all(row['is_sealed'] and row['is_current'] for row in after),
        )

    def test_output_reloads_committed_cancellation_state(self):
        user = self.make_user('cancel-state')

        reservations = self.create(
            user,
            1,
            'multiselect',
        )

        with patch(
            'food.services.deadlines._local_now',
            return_value=self.now,
        ):
            revise_reservation(
                reservations[0],
                {},
                cancelled=True,
                cutoff_hour=10,
            )

        loaded = created_reservations_for_response(
            user,
            reservations,
        )

        with self.assertNumQueries(0):
            result = ReservationSerializer(
                loaded,
                many=True,
            ).data[0]

        self.assertEqual(
            result['status'],
            Reservation.Status.CANCELLED,
        )

        self.assertEqual(result['total_price'], 0)
        self.assertEqual(len(result['history']), 2)

        self.assertTrue(
            result['current_item']['is_cancelled'],
        )

    def test_api_create_response_matches_fresh_history(self):
        for mode in ('food_only', 'legacy', 'multiselect'):
            with self.subTest(mode=mode):
                user = self.make_user(f'api-{mode}')

                self.client.force_authenticate(user=user)

                payload = self.payload(6, mode)

                with patch(
                    'food.services.deadlines._local_now',
                    return_value=self.now,
                ):
                    response = self.client.post(
                        reverse('reservation-list'),
                        payload,
                        format='json',
                    )

                self.assertEqual(
                    response.status_code,
                    201,
                    response.content,
                )

                actual = response.json()

                self.assertEqual(
                    [row['menu'] for row in actual],
                    [row['menu'] for row in payload['reservations']],
                )

                loaded = {row.pk: row for row in user_reservation_history(user)}

                expected = ReservationSerializer(
                    [loaded[row['id']] for row in actual],
                    many=True,
                ).data

                self.assertEqual(actual, expected)

    def test_failed_batch_never_loads_output(self):
        user = self.make_user('rollback')

        self.client.force_authenticate(user=user)

        payload = self.payload(2, 'multiselect')

        payload['reservations'].append(
            payload['reservations'][0].copy(),
        )

        with (
            patch(
                'food.services.deadlines._local_now',
                return_value=self.now,
            ),
            patch(
                'food.views.reservations.created_reservations_for_response',
            ) as output_selector,
        ):
            response = self.client.post(
                reverse('reservation-list'),
                payload,
                format='json',
            )

        self.assertEqual(response.status_code, 400)

        output_selector.assert_not_called()

        self.assertFalse(
            Reservation.objects.filter(
                user=user,
            ).exists(),
        )

        self.assertFalse(
            ReservationItem.objects.filter(
                reservation__user=user,
            ).exists(),
        )
