from django.contrib import admin
from django.test import SimpleTestCase, override_settings
from django.utils import timezone

from datetime import UTC, date, datetime
from types import SimpleNamespace

from common.admin.display import jalali_column
from common.jalali import format_jalali_datetime
from core.models import Notification
from food.models import Food, Holiday, Menu, Reservation


@override_settings(TIME_ZONE='Asia/Tehran', USE_TZ=True)
class JalaliAdminDisplayTests(SimpleTestCase):
    def test_datetime_format(self):
        value = datetime(2026, 12, 11, 13, 15, tzinfo=UTC)

        self.assertEqual(
            format_jalali_datetime(value),
            '1405/09/20 16:45:00',
        )

    def test_datetime_crosses_midnight(self):
        value = datetime(2026, 12, 10, 21, 0, tzinfo=UTC)

        self.assertEqual(
            format_jalali_datetime(value),
            '1405/09/20 00:30:00',
        )

    def test_formatter_uses_default_timezone(self):
        value = datetime(2026, 12, 11, 13, 15, tzinfo=UTC)

        with timezone.override('UTC'):
            self.assertEqual(
                format_jalali_datetime(value),
                '1405/09/20 16:45:00',
            )

    @override_settings(TIME_ZONE='UTC')
    def test_timezone_is_not_hardcoded(self):
        value = datetime(2026, 12, 11, 13, 15, tzinfo=UTC)

        self.assertEqual(
            format_jalali_datetime(value),
            '1405/09/20 13:15:00',
        )

    def test_date_column(self):
        column = jalali_column(Menu, 'date')
        obj = SimpleNamespace(date=date(2026, 12, 11))

        self.assertEqual(
            column(None, obj),
            '1405/09/20',
        )

    def test_datetime_column(self):
        column = jalali_column(Food, 'datetime_modified')

        obj = SimpleNamespace(datetime_modified=datetime(2026, 12, 11, 13, 15, tzinfo=UTC))

        self.assertEqual(
            column(None, obj),
            '1405/09/20 16:45:00',
        )

    def test_null_datetime(self):
        column = jalali_column(Notification, 'expires_at')
        obj = SimpleNamespace(expires_at=None)

        self.assertIsNone(column(None, obj))

    def test_related_date_column(self):
        column = jalali_column(Reservation, 'menu__date')

        obj = SimpleNamespace(menu=SimpleNamespace(date=date(2026, 12, 11)))

        self.assertEqual(
            column(None, obj),
            '1405/09/20',
        )

    def test_null_related_object(self):
        column = jalali_column(Reservation, 'menu__date')
        obj = SimpleNamespace(menu=None)

        self.assertIsNone(column(None, obj))

    def test_direct_column_preserves_ordering(self):
        column = jalali_column(Menu, 'date')

        self.assertEqual(
            column.admin_order_field,
            'date',
        )

    def test_related_column_preserves_ordering(self):
        column = jalali_column(Reservation, 'menu__date')

        self.assertEqual(
            column.admin_order_field,
            'menu__date',
        )

    def test_custom_description(self):
        column = jalali_column(
            Reservation,
            'menu__date',
            description='تاریخ غذا',
        )

        self.assertEqual(
            column.short_description,
            'تاریخ غذا',
        )

    def test_default_description(self):
        column = jalali_column(Menu, 'date')

        self.assertEqual(
            column.short_description,
            Menu._meta.get_field('date').verbose_name,
        )

    def test_rejects_non_date_fields(self):
        with self.assertRaises(TypeError):
            jalali_column(Food, 'name')

    def test_menu_admin_registered_column(self):
        model_admin = admin.site.get_model_admin(Menu)

        self.assertIn(
            'jalali_date',
            model_admin.list_display,
        )

        self.assertEqual(
            model_admin.jalali_date.admin_order_field,
            'date',
        )

    def test_reservation_admin_related_ordering(self):
        model_admin = admin.site.get_model_admin(Reservation)

        self.assertEqual(
            model_admin.menu_date.admin_order_field,
            'menu__date',
        )

    def test_holiday_admin_date_column(self):
        model_admin = admin.site.get_model_admin(Holiday)
        obj = Holiday(date=date(2026, 12, 11))

        self.assertEqual(
            model_admin.jalali_date(obj),
            '1405/09/20',
        )

    def test_notification_admin_columns(self):
        model_admin = admin.site.get_model_admin(Notification)

        for name in ('starts_at', 'expires_at'):
            with self.subTest(name=name):
                column_name = f'jalali_{name}'

                self.assertIn(
                    column_name,
                    model_admin.list_display,
                )

                self.assertEqual(
                    getattr(
                        model_admin,
                        column_name,
                    ).admin_order_field,
                    name,
                )
