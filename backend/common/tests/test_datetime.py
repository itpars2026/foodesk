from django.test import SimpleTestCase, override_settings
from django.utils import timezone

from datetime import UTC, datetime
from unittest.mock import patch

from common.datetime import local_datetime, local_now


class LocalDateTimeTests(SimpleTestCase):
    @override_settings(TIME_ZONE='Asia/Tehran')
    def test_default_zone_ignores_active_zone(self):
        value = datetime(2026, 12, 7, 20, 30, tzinfo=UTC)
        with timezone.override('UTC'), patch('common.datetime.timezone.now', return_value=value):
            self.assertEqual(local_now().strftime('%Y-%m-%d %H:%M'), '2026-12-08 00:00')
            self.assertEqual(local_now(), local_datetime(value))

    @override_settings(TIME_ZONE='UTC')
    def test_configured_zone_is_not_hardcoded(self):
        value = datetime(2026, 12, 7, 20, 30, tzinfo=UTC)
        with timezone.override('Asia/Tehran'), patch('common.datetime.timezone.now', return_value=value):
            self.assertEqual(local_now().strftime('%H%M'), '2030')

    def test_naive_datetime_is_rejected(self):
        with self.assertRaises(ValueError):
            local_datetime(datetime(2026, 12, 7))
