from django.test import TestCase

from copy import deepcopy

from food.serializers.reservations import ReservationBatchInputSerializer
from food.tests.reservations import test_batch_input_performance as fixtures


def error_codes(value):
    if isinstance(value, dict):
        return {key: error_codes(item) for key, item in value.items()}
    if isinstance(value, list):
        return [error_codes(item) for item in value]
    return getattr(value, 'code', None)


class BatchInputEdgeValidation(TestCase):
    @classmethod
    def setUpTestData(cls):
        fixtures.BatchInputPerformanceTests.setUpTestData.__func__(cls)

    payload = fixtures.BatchInputPerformanceTests.payload

    def compare(self, payload):
        before = fixtures._OriginalBatchSerializer(data=deepcopy(payload))
        after = ReservationBatchInputSerializer(data=deepcopy(payload))
        self.assertEqual(before.is_valid(), after.is_valid())
        self.assertEqual(before.errors, after.errors)
        self.assertEqual(error_codes(before.errors), error_codes(after.errors))
        self.assertEqual(before.validated_data, after.validated_data)
        self.assertFalse(hasattr(after, '_batch_related_objects'))

    def test_primary_key_boundaries_and_types(self):
        for value in (
            -(2**63) - 1,
            -(2**63),
            -1,
            0,
            2**63 - 1,
            2**63,
            str(2**63),
            True,
            False,
            '1.5',
            'invalid',
            [],
            {},
            None,
            1.5,
            f' {self.menus[0].pk} ',
            f'+{self.menus[0].pk}',
        ):
            with self.subTest(value=value):
                payload = self.payload(1, 'legacy')
                payload['reservations'][0]['menu'] = value
                self.compare(payload)

    def test_invalid_nested_products(self):
        for plural, singular in (('sides', 'side'), ('drinks', 'drink')):
            for value in (None, True, False, [], {}, 'invalid', -1, 2**63):
                with self.subTest(field=singular, value=value):
                    payload = self.payload()
                    payload['reservations'][0][plural][0][singular] = value
                    self.compare(payload)

    def test_invalid_container_shapes(self):
        for payload in (
            [],
            None,
            {'reservations': {}},
            {'reservations': [None]},
            {'reservations': [1]},
            {'reservations': ['invalid']},
        ):
            with self.subTest(payload=payload):
                self.compare(payload)

    def test_multiple_invalid_fields_preserve_error_codes(self):
        payload = self.payload(2, 'multiselect')
        payload['reservations'][0]['menu'] = -1
        payload['reservations'][0]['building'] = self.inactive_building.pk
        payload['reservations'][1]['food_quantity'] = 0
        payload['reservations'][1]['drinks'][0]['drink'] = -1
        self.compare(payload)
