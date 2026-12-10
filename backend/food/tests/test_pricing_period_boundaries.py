from rest_framework.exceptions import ValidationError

from django.db import DatabaseError, IntegrityError, connection, transaction
from django.test import TestCase

from datetime import date, timedelta
from itertools import pairwise

from core.services.subsidies import jalali_month_bounds
from food.models import PricingPeriod
from food.services.monthly_pricing import MonthlyPricingService


class PricingPeriodBoundaryTests(TestCase):
    def assert_boundaries(self, period):
        start, end = jalali_month_bounds(
            period.jalali_year,
            period.jalali_month,
        )

        self.assertEqual(period.gregorian_start, start)
        self.assertEqual(
            period.gregorian_end_exclusive,
            end + timedelta(days=1),
        )

    def assert_database_rejected(self, operation, sqlstate):
        with self.assertRaises(DatabaseError) as caught, transaction.atomic():
            operation()

        self.assertEqual(
            caught.exception.__cause__.sqlstate,
            sqlstate,
        )

    def test_azar_boundaries(self):
        period = PricingPeriod.objects.create(
            jalali_year=1405,
            jalali_month=9,
        )

        period.refresh_from_db()

        self.assertEqual(
            period.gregorian_start,
            date(2026, 11, 22),
        )

        self.assertEqual(
            period.gregorian_end_exclusive,
            date(2026, 12, 22),
        )

        self.assert_boundaries(period)

    def test_dey_boundaries(self):
        period = PricingPeriod.objects.create(
            jalali_year=1405,
            jalali_month=10,
        )

        period.refresh_from_db()

        self.assertEqual(
            period.gregorian_start,
            date(2026, 12, 22),
        )

        self.assertEqual(
            period.gregorian_end_exclusive,
            date(2027, 1, 21),
        )

        self.assert_boundaries(period)

    def test_leap_esfand_contains_thirty_days(self):
        period = PricingPeriod.objects.create(
            jalali_year=1403,
            jalali_month=12,
        )

        period.refresh_from_db()

        self.assertEqual(
            (period.gregorian_end_exclusive - period.gregorian_start).days,
            30,
        )

        self.assert_boundaries(period)

    def test_non_leap_esfand_contains_twenty_nine_days(self):
        period = PricingPeriod.objects.create(
            jalali_year=1405,
            jalali_month=12,
        )

        period.refresh_from_db()

        self.assertEqual(
            (period.gregorian_end_exclusive - period.gregorian_start).days,
            29,
        )

        self.assert_boundaries(period)

    def test_year_transition_has_no_gap_or_overlap(self):
        previous = PricingPeriod.objects.create(
            jalali_year=1405,
            jalali_month=12,
        )

        following = PricingPeriod.objects.create(
            jalali_year=1406,
            jalali_month=1,
        )

        previous.refresh_from_db()
        following.refresh_from_db()

        self.assertEqual(
            previous.gregorian_end_exclusive,
            following.gregorian_start,
        )

    def test_bulk_create_generates_correct_boundaries(self):
        PricingPeriod.objects.bulk_create(
            [
                PricingPeriod(
                    jalali_year=1405,
                    jalali_month=month,
                )
                for month in range(1, 13)
            ]
        )

        periods = list(
            PricingPeriod.objects.order_by(
                'jalali_year',
                'jalali_month',
            )
        )

        self.assertEqual(len(periods), 12)

        for period in periods:
            self.assert_boundaries(period)

        for previous, following in pairwise(periods):
            self.assertEqual(
                previous.gregorian_end_exclusive,
                following.gregorian_start,
            )

    def test_direct_sql_insert_generates_boundaries(self):
        with connection.cursor() as cursor:
            cursor.execute(
                """
                INSERT INTO food_pricingperiod (
                    jalali_year,
                    jalali_month,
                    is_locked,
                    datetime_created,
                    datetime_modified
                )
                VALUES (%s, %s, FALSE, NOW(), NOW())
                RETURNING id
                """,
                [1405, 9],
            )

            period_id = cursor.fetchone()[0]

        period = PricingPeriod.objects.get(pk=period_id)

        self.assert_boundaries(period)

    def test_generated_start_cannot_be_overwritten(self):
        period = PricingPeriod.objects.create(
            jalali_year=1405,
            jalali_month=9,
        )

        def overwrite():
            with connection.cursor() as cursor:
                cursor.execute(
                    """
                    UPDATE food_pricingperiod
                    SET gregorian_start = %s
                    WHERE id = %s
                    """,
                    [date(2026, 1, 1), period.pk],
                )

        self.assert_database_rejected(overwrite, '428C9')

        period.refresh_from_db()
        self.assert_boundaries(period)

    def test_generated_end_cannot_be_overwritten(self):
        period = PricingPeriod.objects.create(
            jalali_year=1405,
            jalali_month=9,
        )

        def overwrite():
            with connection.cursor() as cursor:
                cursor.execute(
                    """
                    UPDATE food_pricingperiod
                    SET gregorian_end_exclusive = %s
                    WHERE id = %s
                    """,
                    [date(2027, 1, 1), period.pk],
                )

        self.assert_database_rejected(overwrite, '428C9')

        period.refresh_from_db()
        self.assert_boundaries(period)

    def test_period_identity_remains_immutable(self):
        period = PricingPeriod.objects.create(
            jalali_year=1405,
            jalali_month=9,
        )

        self.assert_database_rejected(
            lambda: PricingPeriod.objects.filter(
                pk=period.pk,
            ).update(jalali_month=10),
            '23514',
        )

        period.refresh_from_db()

        self.assertEqual(period.jalali_month, 9)
        self.assert_boundaries(period)

    def test_minimum_and_maximum_supported_years(self):
        for year in (1, 9376):
            for month in (1, 12):
                with self.subTest(year=year, month=month):
                    period = PricingPeriod.objects.create(
                        jalali_year=year,
                        jalali_month=month,
                    )

                    period.refresh_from_db()
                    self.assert_boundaries(period)

    def test_incomplete_year_rejected_by_database(self):
        for month in (1, 12):
            with self.subTest(month=month), self.assertRaises(IntegrityError), transaction.atomic():
                PricingPeriod.objects.create(
                    jalali_year=9377,
                    jalali_month=month,
                )

    def test_incomplete_year_rejected_by_service(self):
        for month in (1, 12):
            with self.subTest(month=month), self.assertRaises(ValidationError):
                MonthlyPricingService.validate_period(
                    9377,
                    month,
                )

    def test_database_calendar_matches_full_python_domain(self):
        with connection.cursor() as cursor:
            cursor.execute(
                """
                SELECT
                    y,
                    m,
                    public.food_jalali_month_boundary(y, m, 0),
                    public.food_jalali_month_boundary(y, m, 1)
                FROM generate_series(1, 9376) AS years(y)
                CROSS JOIN generate_series(1, 12) AS months(m)
                ORDER BY y, m
                """
            )

            rows = cursor.fetchall()

        self.assertEqual(len(rows), 112512)

        previous_end = None

        for year, month, sql_start, sql_end in rows:
            expected_start, expected_end = jalali_month_bounds(
                year,
                month,
            )

            self.assertEqual(
                sql_start,
                expected_start,
                f'Start mismatch for {year}/{month:02d}',
            )

            self.assertEqual(
                sql_end,
                expected_end + timedelta(days=1),
                f'End mismatch for {year}/{month:02d}',
            )

            if previous_end is not None:
                self.assertEqual(
                    previous_end,
                    sql_start,
                    f'Gap or overlap for {year}/{month:02d}',
                )

            previous_end = sql_end
