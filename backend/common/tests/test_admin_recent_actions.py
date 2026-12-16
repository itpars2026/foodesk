from django.template.loader import get_template
from django.test import SimpleTestCase

from pathlib import Path


class JalaliRecentActionsTests(SimpleTestCase):
    template_name = 'unfold/helpers/history.html'

    def test_recent_actions_template(self):
        template = get_template(self.template_name)
        path = Path(template.origin.name)
        self.assertIn('common/templates/unfold/helpers/history.html', path.as_posix())
        source = path.read_text()
        self.assertIn('{{ entry.action_time|jalali_datetime }}', source)
        self.assertNotIn('{{ entry.action_time }}', source)

    def test_recent_actions_preserves_user_scope(self):
        template = get_template(self.template_name)

        source = Path(template.origin.name).read_text()

        self.assertIn(
            '{% get_admin_log 20 as admin_log for_user user %}',
            source,
        )
