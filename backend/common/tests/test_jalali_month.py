from django.test import SimpleTestCase, override_settings
from django.utils import timezone

from datetime import UTC, date, datetime, timedelta

from common.jalali import (
    current_and_next_jalali_month,
    jalali_month_bounds,
    jalali_month_index,
    jalali_month_range,
    next_jalali_month,
)


class JalaliMonthTests(SimpleTestCase):
    def test_next_month(self):
        for month, expected in ((9, (1405, 10)), (12, (1406, 1))):
            with self.subTest(month=month):
                self.assertEqual(next_jalali_month(1405, month), expected)

    def test_invalid_year_or_month(self):
        for year, month in ((0, 1), (1405, 0), (1405, 13)):
            with self.subTest(year=year, month=month), self.assertRaises(ValueError):
                next_jalali_month(year, month)

    def test_month_lengths(self):
        cases = [(1405, month, 31 if month <= 6 else 30) for month in range(1, 12)]
        cases.extend(((1403, 12, 30), (1404, 12, 29)))
        for year, month, expected in cases:
            with self.subTest(year=year, month=month):
                start, end = jalali_month_range(year, month)
                self.assertEqual((end - start).days, expected)

    def test_inclusive_and_exclusive_bounds(self):
        start, end = jalali_month_range(1405, 9)
        first, last = jalali_month_bounds(1405, 9)

        self.assertEqual(first, start)
        self.assertEqual(last, end - timedelta(days=1))

    def test_known_gregorian_boundaries(self):
        self.assertEqual(
            jalali_month_range(1405, 9),
            (date(2026, 11, 22), date(2026, 12, 22)),
        )

    def test_no_gap_or_overlap(self):
        for month in range(1, 13):
            with self.subTest(month=month):
                _, end = jalali_month_range(1405, month)
                following = next_jalali_month(1405, month)
                next_start, _ = jalali_month_range(*following)

                self.assertEqual(end, next_start)

    def test_month_index_round_trip(self):
        for month in range(1, 13):
            with self.subTest(month=month):
                index = jalali_month_index(1405, month)
                year, month_zero = divmod(index, 12)

                self.assertEqual((year, month_zero + 1), (1405, month))

    def test_month_index_year_transition(self):
        self.assertEqual(
            jalali_month_index(1406, 1),
            jalali_month_index(1405, 12) + 1,
        )

    @override_settings(TIME_ZONE='Asia/Tehran')
    def test_current_month_uses_configured_timezone(self):
        now = datetime(2026, 11, 21, 21, 0, tzinfo=UTC)

        with timezone.override('UTC'):
            self.assertEqual(
                current_and_next_jalali_month(now),
                ((1405, 9), (1405, 10)),
            )

    @override_settings(TIME_ZONE='UTC')
    def test_current_month_timezone_is_not_hardcoded(self):
        now = datetime(2026, 11, 21, 21, 0, tzinfo=UTC)

        self.assertEqual(
            current_and_next_jalali_month(now),
            ((1405, 8), (1405, 9)),
        )
