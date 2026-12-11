from django.contrib import admin
from django.contrib.admin.helpers import AdminReadonlyField
from django.forms import modelform_factory
from django.template.loader import get_template
from django.test import SimpleTestCase, override_settings
from django.utils import timezone

from datetime import UTC, date, datetime
from pathlib import Path

from common.admin.readonly import jalali_readonly_contents
from core.models import Notification, NotificationRecipient
from food.models import Food, Holiday, Menu, Reservation


@override_settings(TIME_ZONE='Asia/Tehran', USE_TZ=True)
class JalaliAdminReadonlyTests(SimpleTestCase):
    def make_readonly(self, model, instance, field_name):
        form_class = modelform_factory(model, fields=())
        form = form_class(instance=instance)

        return AdminReadonlyField(
            form,
            field_name,
            True,
            model_admin=admin.site.get_model_admin(model),
        )

    def test_readonly_date(self):
        instance = Menu(date=date(2026, 12, 11))

        field = self.make_readonly(Menu, instance, 'date')

        self.assertEqual(
            jalali_readonly_contents(field),
            '1405/09/20',
        )

    def test_readonly_datetime(self):
        instance = Food(datetime_created=datetime(2026, 12, 11, 13, 15, tzinfo=UTC))

        field = self.make_readonly(Food, instance, 'datetime_created')

        self.assertEqual(
            jalali_readonly_contents(field),
            '1405/09/20 16:45:00',
        )

    def test_readonly_datetime_uses_default_timezone(self):
        instance = Notification(starts_at=datetime(2026, 12, 11, 13, 15, tzinfo=UTC))

        field = self.make_readonly(Notification, instance, 'starts_at')

        with timezone.override('UTC'):
            self.assertEqual(
                jalali_readonly_contents(field),
                '1405/09/20 16:45:00',
            )

    def test_readonly_datetime_crosses_midnight(self):
        instance = Holiday(cancelled_at=datetime(2026, 12, 10, 21, 0, tzinfo=UTC))

        field = self.make_readonly(Holiday, instance, 'cancelled_at')

        self.assertEqual(
            jalali_readonly_contents(field),
            '1405/09/20 00:30:00',
        )

    def test_null_datetime(self):
        instance = Notification(expires_at=None)

        field = self.make_readonly(Notification, instance, 'expires_at')

        self.assertEqual(
            jalali_readonly_contents(field),
            field.empty_value_display,
        )

    def test_non_date_uses_original_renderer(self):
        instance = Food(name='Test food')

        field = self.make_readonly(Food, instance, 'name')

        self.assertEqual(
            jalali_readonly_contents(field),
            field.contents(),
        )

    def test_non_date_html_escaping_is_preserved(self):
        instance = Food(name='<script>alert(1)</script>')

        field = self.make_readonly(Food, instance, 'name')

        result = jalali_readonly_contents(field)

        self.assertNotIn('<script>', result)
        self.assertIn('&lt;script&gt;', result)

    def test_computed_readonly_field_is_preserved(self):
        instance = Food(
            price=100000,
            container_price=5000,
        )

        field = self.make_readonly(Food, instance, 'total_price')

        self.assertEqual(
            jalali_readonly_contents(field),
            field.contents(),
        )

    def test_original_readonly_names_are_preserved(self):
        model_admin = admin.site.get_model_admin(Food)

        self.assertIn(
            'datetime_created',
            model_admin.readonly_fields,
        )

        self.assertIn(
            'datetime_modified',
            model_admin.readonly_fields,
        )

    def test_reservation_permissions_are_preserved(self):
        model_admin = admin.site.get_model_admin(Reservation)

        self.assertFalse(model_admin.has_change_permission(None))
        self.assertFalse(model_admin.has_add_permission(None))
        self.assertFalse(model_admin.has_delete_permission(None))

    def test_recipient_permissions_are_preserved(self):
        model_admin = admin.site.get_model_admin(NotificationRecipient)

        self.assertFalse(model_admin.has_change_permission(None))
        self.assertFalse(model_admin.has_add_permission(None))
        self.assertFalse(model_admin.has_delete_permission(None))

    def test_custom_template_has_priority(self):
        template = get_template('unfold/helpers/field_readonly_value.html')

        path = Path(template.origin.name)

        self.assertIn('common/templates', path.as_posix())

    def test_template_renders_jalali_date(self):
        instance = Menu(date=date(2026, 12, 11))

        field = self.make_readonly(Menu, instance, 'date')

        template = get_template('unfold/helpers/field_readonly_value.html')

        html = template.render({'field': field})

        self.assertIn('1405/09/20', html)
        self.assertNotIn('2026', html)

    def test_template_renders_jalali_datetime(self):
        instance = Notification(starts_at=datetime(2026, 12, 11, 13, 15, tzinfo=UTC))

        field = self.make_readonly(Notification, instance, 'starts_at')

        template = get_template('unfold/helpers/field_readonly_value.html')

        html = template.render({'field': field})

        self.assertIn('1405/09/20 16:45:00', html)

    def test_template_renders_empty_value(self):
        instance = NotificationRecipient(read_at=None)

        field = self.make_readonly(
            NotificationRecipient,
            instance,
            'read_at',
        )

        template = get_template('unfold/helpers/field_readonly_value.html')

        html = template.render({'field': field})

        self.assertIn(
            str(field.empty_value_display),
            html,
        )
