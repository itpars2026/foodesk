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
        for zone, active, value, expected in (
            ('Asia/Tehran', 'Asia/Tehran', datetime(2026, 12, 11, 13, 15, tzinfo=UTC), '1405/09/20 16:45:00'),
            ('Asia/Tehran', 'Asia/Tehran', datetime(2026, 12, 10, 21, 0, tzinfo=UTC), '1405/09/20 00:30:00'),
            ('Asia/Tehran', 'UTC', datetime(2026, 12, 11, 13, 15, tzinfo=UTC), '1405/09/20 16:45:00'),
            ('UTC', 'UTC', datetime(2026, 12, 11, 13, 15, tzinfo=UTC), '1405/09/20 13:15:00'),
        ):
            with (
                self.subTest(zone=zone, active=active, value=value),
                self.settings(TIME_ZONE=zone),
                timezone.override(active),
            ):
                self.assertEqual(jalali_datetime(value), expected)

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

    def test_global_history_template(self):
        template = get_template('admin/object_history.html')
        path = Path(template.origin.name)
        self.assertIn('common/templates/admin', path.as_posix())
        source = path.read_text()
        self.assertIn('{% load i18n admin_urls jalali_admin %}', source)
        self.assertIn('{{ action.action_time|jalali_datetime }}', source)
        self.assertNotIn('action.action_time|date:', source)

    def test_registered_admins_use_global_history_template(self):
        for model in (Food, Menu, Reservation, Holiday, Notification, NotificationRecipient, get_user_model()):
            with self.subTest(model=model.__name__):
                self.assertIsNone(admin.site.get_model_admin(model).object_history_template)
