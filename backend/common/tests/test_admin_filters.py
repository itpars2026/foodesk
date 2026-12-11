from django.contrib import admin
from django.contrib.admin.utils import get_fields_from_path
from django.test import RequestFactory, SimpleTestCase, override_settings
from django.utils import timezone

from datetime import UTC, date, datetime
from unittest.mock import patch

from common.admin.filters import JalaliDateListFilter
from core.models import NotificationRecipient
from food.models import Menu, Reservation


@override_settings(TIME_ZONE='Asia/Tehran', USE_TZ=True)
class JalaliAdminFilterTests(SimpleTestCase):
    def make_filter(
        self,
        model=Menu,
        field_path='date',
        now=None,
        params=None,
    ):
        if now is None:
            now = datetime(
                2026,
                12,
                11,
                12,
                0,
                tzinfo=UTC,
            )

        request = RequestFactory().get('/admin/')
        model_admin = admin.site.get_model_admin(model)

        field = get_fields_from_path(
            model,
            field_path,
        )[-1]

        local = timezone.localtime(
            now,
            timezone.get_default_timezone(),
        )

        with patch(
            'common.admin.filters.local_now',
            return_value=local,
        ):
            return JalaliDateListFilter(
                field,
                request,
                dict(params or {}),
                model,
                model_admin,
                field_path,
            )

    def test_all_dates(self):
        spec = self.make_filter()
        self.assertEqual(
            dict(spec.links)['همه تاریخ‌ها'],  # noqa: RUF001
            {},
        )

    def test_today(self):
        spec = self.make_filter()
        self.assertEqual(
            dict(spec.links)['امروز'],
            {
                'date__gte': date(2026, 12, 11),
                'date__lt': date(2026, 12, 12),
            },
        )

    def test_past_seven_days_preserves_django_semantics(self):
        spec = self.make_filter()
        self.assertEqual(
            dict(spec.links)['۷ روز گذشته'],  # noqa: RUF001
            {
                'date__gte': date(2026, 12, 4),
                'date__lt': date(2026, 12, 12),
            },
        )

    def test_jalali_month(self):
        spec = self.make_filter()
        self.assertEqual(
            dict(spec.links)['این ماه'],
            {
                'date__gte': date(2026, 11, 22),
                'date__lt': date(2026, 12, 22),
            },
        )

    def test_jalali_year(self):
        spec = self.make_filter()
        self.assertEqual(
            dict(spec.links)['امسال'],
            {
                'date__gte': date(2026, 3, 21),
                'date__lt': date(2027, 3, 21),
            },
        )

    def test_first_day_of_farvardin(self):
        spec = self.make_filter(
            now=datetime(
                2026,
                3,
                21,
                12,
                0,
                tzinfo=UTC,
            ),
        )
        self.assertEqual(
            dict(spec.links)['این ماه'],
            {
                'date__gte': date(2026, 3, 21),
                'date__lt': date(2026, 4, 21),
            },
        )

    def test_leap_year_esfand(self):
        spec = self.make_filter(
            now=datetime(
                2025,
                3,
                20,
                12,
                0,
                tzinfo=UTC,
            ),
        )
        self.assertEqual(
            dict(spec.links)['این ماه'],
            {
                'date__gte': date(2025, 2, 19),
                'date__lt': date(2025, 3, 21),
            },
        )

    def test_related_date_filter(self):
        spec = self.make_filter(
            Reservation,
            'menu__date',
        )
        self.assertEqual(
            dict(spec.links)['این ماه'],
            {
                'menu__date__gte': date(2026, 11, 22),
                'menu__date__lt': date(2026, 12, 22),
            },
        )

    def test_datetime_month_boundaries(self):
        spec = self.make_filter(
            NotificationRecipient,
            'read_at',
        )

        result = dict(spec.links)['این ماه']

        self.assertEqual(
            result['read_at__gte'].astimezone(UTC),
            datetime(
                2026,
                11,
                21,
                20,
                30,
                tzinfo=UTC,
            ),
        )

        self.assertEqual(
            result['read_at__lt'].astimezone(UTC),
            datetime(
                2026,
                12,
                21,
                20,
                30,
                tzinfo=UTC,
            ),
        )

    def test_nullable_date_options(self):
        spec = self.make_filter(
            NotificationRecipient,
            'read_at',
        )

        links = dict(spec.links)

        self.assertEqual(
            links['بدون تاریخ'],
            {'read_at__isnull': True},
        )
        self.assertEqual(
            links['دارای تاریخ'],
            {'read_at__isnull': False},
        )

    def test_non_nullable_date_options(self):
        links = dict(self.make_filter().links)

        self.assertNotIn('بدون تاریخ', links)
        self.assertNotIn('دارای تاریخ', links)

    def test_tehran_midnight(self):
        spec = self.make_filter(
            now=datetime(
                2026,
                12,
                10,
                21,
                0,
                tzinfo=UTC,
            ),
        )
        self.assertEqual(
            dict(spec.links)['امروز']['date__gte'],
            date(2026, 12, 11),
        )

    def test_active_timezone_does_not_change_boundaries(self):
        with timezone.override('UTC'):
            spec = self.make_filter(
                now=datetime(
                    2026,
                    12,
                    10,
                    21,
                    0,
                    tzinfo=UTC,
                ),
            )

        self.assertEqual(
            dict(spec.links)['امروز']['date__gte'],
            date(2026, 12, 11),
        )

    def test_menu_admin_registration(self):
        model_admin = admin.site.get_model_admin(Menu)

        self.assertIn(
            ('date', JalaliDateListFilter),
            model_admin.list_filter,
        )

    def test_reservation_admin_registration(self):
        model_admin = admin.site.get_model_admin(Reservation)

        self.assertIn(
            ('menu__date', JalaliDateListFilter),
            model_admin.list_filter,
        )

    def test_recipient_admin_registration(self):
        model_admin = admin.site.get_model_admin(
            NotificationRecipient,
        )

        self.assertIn(
            ('read_at', JalaliDateListFilter),
            model_admin.list_filter,
        )

    def test_expected_parameters(self):
        spec = self.make_filter(
            NotificationRecipient,
            'read_at',
        )

        self.assertEqual(
            set(spec.expected_parameters()),
            {
                'read_at__gte',
                'read_at__lt',
                'read_at__isnull',
            },
        )

    def test_existing_url_parameters_are_preserved(self):
        spec = self.make_filter(
            params={
                'date__gte': ['2026-11-22'],
                'date__lt': ['2026-12-22'],
            },
        )

        self.assertEqual(
            spec.date_params,
            {
                'date__gte': '2026-11-22',
                'date__lt': '2026-12-22',
            },
        )
