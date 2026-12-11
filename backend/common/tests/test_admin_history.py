from django.contrib import admin
from django.contrib.admin.models import LogEntry
from django.contrib.auth import get_user_model
from django.template import Context, Template
from django.template.loader import get_template
from django.test import SimpleTestCase, override_settings
from django.utils import timezone

from datetime import UTC, datetime
from pathlib import Path

from common.templatetags.jalali_admin import jalali_datetime
from core.models import Notification, NotificationRecipient
from food.models import Food, Holiday, Menu, Reservation


@override_settings(TIME_ZONE='Asia/Tehran', USE_TZ=True)
class JalaliAdminHistoryTests(SimpleTestCase):
    def test_history_timestamp(self):
        value = datetime(2026, 12, 11, 13, 15, tzinfo=UTC)

        self.assertEqual(
            jalali_datetime(value),
            '1405/09/20 16:45:00',
        )

    def test_history_midnight_boundary(self):
        value = datetime(2026, 12, 10, 21, 0, tzinfo=UTC)

        self.assertEqual(
            jalali_datetime(value),
            '1405/09/20 00:30:00',
        )

    def test_history_uses_default_timezone(self):
        value = datetime(2026, 12, 11, 13, 15, tzinfo=UTC)

        with timezone.override('UTC'):
            self.assertEqual(
                jalali_datetime(value),
                '1405/09/20 16:45:00',
            )

    @override_settings(TIME_ZONE='UTC')
    def test_history_timezone_not_hardcoded(self):
        value = datetime(2026, 12, 11, 13, 15, tzinfo=UTC)

        self.assertEqual(
            jalali_datetime(value),
            '1405/09/20 13:15:00',
        )

    def test_null_timestamp(self):
        self.assertEqual(jalali_datetime(None), '')

    def test_log_entry_timestamp_is_not_modified(self):
        value = datetime(2026, 12, 11, 13, 15, tzinfo=UTC)

        entry = LogEntry(action_time=value)

        jalali_datetime(entry.action_time)

        self.assertEqual(entry.action_time, value)

    def test_template_filter_renders_timestamp(self):
        template = Template('{% load jalali_admin %}{{ timestamp|jalali_datetime }}')

        html = template.render(
            Context(
                {
                    'timestamp': datetime(
                        2026,
                        12,
                        11,
                        13,
                        15,
                        tzinfo=UTC,
                    ),
                }
            )
        )

        self.assertEqual(
            html,
            '1405/09/20 16:45:00',
        )

    def test_global_history_template_is_discoverable(self):
        template = get_template('admin/object_history.html')
        path = Path(template.origin.name)

        self.assertIn('common/templates/admin', path.as_posix())

    def test_global_history_template_uses_jalali_filter(self):
        template = get_template('admin/object_history.html')
        source = Path(template.origin.name).read_text()

        self.assertIn('{% load i18n admin_urls jalali_admin %}', source)
        self.assertIn('{{ action.action_time|jalali_datetime }}', source)
        self.assertNotIn('action.action_time|date:', source)

    def test_food_admins_use_global_history_template(self):
        for model in (Food, Menu, Reservation, Holiday):
            with self.subTest(model=model.__name__):
                model_admin = admin.site.get_model_admin(model)
                self.assertIsNone(model_admin.object_history_template)

    def test_notification_admins_use_global_history_template(self):
        for model in (Notification, NotificationRecipient):
            with self.subTest(model=model.__name__):
                model_admin = admin.site.get_model_admin(model)
                self.assertIsNone(model_admin.object_history_template)

    def test_user_admin_uses_global_history_template(self):
        model_admin = admin.site.get_model_admin(get_user_model())
        self.assertIsNone(model_admin.object_history_template)

    def test_unrelated_admin_uses_default_history_resolution(self):
        model_admin = admin.ModelAdmin(
            Food,
            admin.site,
        )

        self.assertIsNone(model_admin.object_history_template)
