from django.test import SimpleTestCase, override_settings

from datetime import UTC, date, datetime
from unittest.mock import patch

from food.excel.exports.daily import daily_report_filename


@override_settings(TIME_ZONE='Asia/Tehran')
class DailyReportFilenameTests(SimpleTestCase):
    @patch('common.datetime.timezone.now', return_value=datetime(2026, 12, 8, 13, 15, tzinfo=UTC))
    def test_range_and_tehran_time(self, _now):
        self.assertEqual(
            daily_report_filename(date(2026, 12, 5), date(2026, 12, 8)),
            'daily-report-14050914-14050917-1645.xlsx',
        )

    @patch('common.datetime.timezone.now', return_value=datetime(2026, 12, 7, 20, 30, tzinfo=UTC))
    def test_single_day_and_midnight(self, _now):
        self.assertEqual(
            daily_report_filename(date(2026, 12, 8), date(2026, 12, 8)),
            'daily-report-14050917-14050917-0000.xlsx',
        )
