from rest_framework import serializers

from django.test import TestCase

from copy import deepcopy
from datetime import date

from core.models import Building
from food.models import Drink, Food, Menu, MenuCategory, Side
from food.serializers.reservations import (
    ReservationBatchInputSerializer,
    ReservationInputSerializer,
)


class _OriginalBatchSerializer(serializers.Serializer):
    reservations = ReservationInputSerializer(many=True, allow_empty=False)


class BatchInputPerformanceTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.building = Building.objects.create(number='2101')

        cls.inactive_building = Building.objects.create(
            number='2201',
            is_active=False,
        )

        cls.food = Food.objects.create(
            name='Batch input food',
            price=100000,
            container_price=10000,
        )

        cls.side = Side.objects.create(
            name='Batch input side',
            price=20000,
        )

        cls.second_side = Side.objects.create(
            name='Batch second side',
            price=15000,
        )

        cls.drink = Drink.objects.create(
            name='Batch input drink',
            price=10000,
        )

        cls.second_drink = Drink.objects.create(
            name='Batch second drink',
            price=8000,
        )

        cls.menus = []

        for index in range(100):
            category = MenuCategory.objects.create(
                name=f'Batch input {index}',
                slug=f'batch-input-{index}',
                sort_order=index,
            )

            cls.menus.append(
                Menu.objects.create(
                    food=cls.food,
                    category=category,
                    date=date(2099, 1, 5),
                )
            )

    def payload(self, size=1, mode='multiselect'):
        rows = []

        for menu in reversed(self.menus[:size]):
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
                    }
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
                    }
                )

            rows.append(row)

        return {'reservations': rows}

    def assert_equivalent(self, payload):
        before = _OriginalBatchSerializer(data=deepcopy(payload))
        after = ReservationBatchInputSerializer(data=deepcopy(payload))

        self.assertEqual(before.is_valid(), after.is_valid())
        self.assertEqual(before.errors, after.errors)
        self.assertEqual(before.validated_data, after.validated_data)

        self.assertFalse(
            hasattr(after, '_batch_related_objects'),
        )

        return after

    def assert_scaling(self, mode, count):
        for size in (1, 6, 12, 30, 100):
            with self.subTest(mode=mode, size=size):
                payload = self.payload(size, mode)

                serializer = ReservationBatchInputSerializer(
                    data=payload,
                )

                with self.assertNumQueries(count):
                    serializer.is_valid(raise_exception=True)

                rows = serializer.validated_data['reservations']

                self.assertEqual(len(rows), size)

                self.assertEqual(
                    [row['menu'].pk for row in rows],
                    [row['menu'] for row in payload['reservations']],
                )

                self.assertFalse(
                    hasattr(serializer, '_batch_related_objects'),
                )

    def test_food_only_uses_two_queries(self):
        self.assert_scaling('food_only', 2)

    def test_legacy_uses_four_queries(self):
        self.assert_scaling('legacy', 4)

    def test_multiselect_uses_four_queries(self):
        self.assert_scaling('multiselect', 4)

    def test_validated_data_matches_original(self):
        for mode in ('food_only', 'legacy', 'multiselect'):
            with self.subTest(mode=mode):
                result = self.assert_equivalent(
                    self.payload(12, mode),
                )

                self.assertTrue(result.is_valid())

    def test_nonexistent_related_objects(self):
        for field in ('menu', 'building', 'side', 'drink'):
            payload = self.payload(2, 'legacy')
            payload['reservations'][1][field] = 999999999

            with self.subTest(field=field):
                result = self.assert_equivalent(payload)
                self.assertFalse(result.is_valid())

    def test_inactive_building_is_rejected(self):
        payload = self.payload()
        payload['reservations'][0]['building'] = self.inactive_building.pk

        result = self.assert_equivalent(payload)

        self.assertFalse(result.is_valid())

    def test_duplicate_multiselect_product_is_rejected(self):
        payload = self.payload()
        row = payload['reservations'][0]

        row['sides'].append(
            row['sides'][0].copy(),
        )

        result = self.assert_equivalent(payload)
        self.assertFalse(result.is_valid())

    def test_legacy_and_multiselect_conflict(self):
        payload = self.payload()

        payload['reservations'][0]['side'] = self.side.pk

        result = self.assert_equivalent(payload)
        self.assertFalse(result.is_valid())

    def test_integer_string_primary_keys(self):
        payload = self.payload(6, 'multiselect')

        for row in payload['reservations']:
            row['menu'] = str(row['menu'])
            row['building'] = str(row['building'])

            for entry in row['sides']:
                entry['side'] = str(entry['side'])

            for entry in row['drinks']:
                entry['drink'] = str(entry['drink'])

        result = self.assert_equivalent(payload)
        self.assertTrue(result.is_valid())

    def test_invalid_primary_key_types(self):
        for value in (True, False, 'invalid', [], {}, None, 1.5):
            payload = self.payload()
            payload['reservations'][0]['menu'] = value

            with self.subTest(value=value):
                self.assert_equivalent(payload)

    def test_nested_missing_product_and_invalid_quantity(self):
        payload = self.payload()

        payload['reservations'][0]['sides'] = [
            {'side': 999999999, 'quantity': 0},
        ]

        result = self.assert_equivalent(payload)
        self.assertFalse(result.is_valid())

    def test_missing_and_empty_batch(self):
        for payload in ({}, {'reservations': []}, {'reservations': None}):
            with self.subTest(payload=payload):
                result = self.assert_equivalent(payload)
                self.assertFalse(result.is_valid())

    def test_optional_null_legacy_selections(self):
        payload = self.payload(2, 'food_only')

        for row in payload['reservations']:
            row['side'] = None
            row['drink'] = None

        result = self.assert_equivalent(payload)

        self.assertTrue(result.is_valid())

        for row in result.validated_data['reservations']:
            self.assertEqual(row['side_quantity'], 0)
            self.assertEqual(row['drink_quantity'], 0)

    def test_invalid_quantity_boundaries(self):
        for quantity in (0, -1, 32768, 'invalid'):
            payload = self.payload()

            payload['reservations'][0]['food_quantity'] = quantity

            with self.subTest(quantity=quantity):
                result = self.assert_equivalent(payload)
                self.assertFalse(result.is_valid())

    def test_lookup_is_not_shared_between_instances(self):
        payload = self.payload(1, 'food_only')

        first = ReservationBatchInputSerializer(data=payload)
        first.is_valid(raise_exception=True)

        Building.objects.filter(pk=self.building.pk).update(
            is_active=False,
        )

        second = ReservationBatchInputSerializer(data=payload)

        self.assertFalse(second.is_valid())

        self.assertFalse(
            hasattr(first, '_batch_related_objects'),
        )

        self.assertFalse(
            hasattr(second, '_batch_related_objects'),
        )
