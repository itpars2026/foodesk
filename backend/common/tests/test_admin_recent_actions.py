from django.template.loader import get_template
from django.test import SimpleTestCase, override_settings

from datetime import UTC, datetime
from pathlib import Path

from common.templatetags.jalali_admin import jalali_datetime


@override_settings(TIME_ZONE='Asia/Tehran', USE_TZ=True)
class JalaliRecentActionsTests(SimpleTestCase):
    template_name = 'unfold/helpers/history.html'

    def test_custom_template_has_priority(self):
        template = get_template(self.template_name)

        self.assertIn(
            'common/templates/unfold/helpers/history.html',
            Path(template.origin.name).as_posix(),
        )

    def test_recent_actions_uses_jalali_filter(self):
        template = get_template(self.template_name)

        source = Path(template.origin.name).read_text()

        self.assertIn(
            '{{ entry.action_time|jalali_datetime }}',
            source,
        )

        self.assertNotIn(
            '{{ entry.action_time }}',
            source,
        )

    def test_recent_actions_preserves_user_scope(self):
        template = get_template(self.template_name)

        source = Path(template.origin.name).read_text()

        self.assertIn(
            '{% get_admin_log 20 as admin_log for_user user %}',
            source,
        )

    def test_recent_actions_timestamp(self):
        timestamp = datetime(
            2026,
            12,
            11,
            13,
            15,
            tzinfo=UTC,
        )

        self.assertEqual(
            jalali_datetime(timestamp),
            '1405/09/20 16:45:00',
        )

    def test_recent_actions_midnight_boundary(self):
        timestamp = datetime(
            2026,
            12,
            10,
            21,
            0,
            tzinfo=UTC,
        )

        self.assertEqual(
            jalali_datetime(timestamp),
            '1405/09/20 00:30:00',
        )
