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

    def test_standard_date_ranges(self):
        links = dict(self.make_filter().links)
        self.assertEqual(links['همه تاریخ‌ها'], {})  # noqa: RUF001
        for label, start, end in (
            ('امروز', date(2026, 12, 11), date(2026, 12, 12)),
            ('۷ روز گذشته', date(2026, 12, 4), date(2026, 12, 12)),  # noqa: RUF001
            ('این ماه', date(2026, 11, 22), date(2026, 12, 22)),
            ('امسال', date(2026, 3, 21), date(2027, 3, 21)),
        ):
            with self.subTest(label=label):
                self.assertEqual(links[label], {'date__gte': start, 'date__lt': end})

    def test_month_boundary_dates(self):
        for now, start, end in (
            (datetime(2026, 3, 21, 12, tzinfo=UTC), date(2026, 3, 21), date(2026, 4, 21)),
            (datetime(2025, 3, 20, 12, tzinfo=UTC), date(2025, 2, 19), date(2025, 3, 21)),
        ):
            with self.subTest(now=now):
                spec = self.make_filter(now=now)
                self.assertEqual(dict(spec.links)['این ماه'], {'date__gte': start, 'date__lt': end})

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

    def test_admin_registration(self):
        for model, field in ((Menu, 'date'), (Reservation, 'menu__date'), (NotificationRecipient, 'read_at')):
            with self.subTest(model=model.__name__, field=field):
                self.assertIn((field, JalaliDateListFilter), admin.site.get_model_admin(model).list_filter)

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
