from django.contrib import admin
from django.contrib.auth import get_user_model
from django.contrib.staticfiles import finders
from django.core.exceptions import ValidationError
from django.test import RequestFactory, SimpleTestCase, override_settings
from django.utils import timezone

from datetime import UTC, date, datetime

from common.admin.fields import JalaliDateField, JalaliDateTimeField
from common.admin.widgets import JalaliDatePickerWidget, JalaliDateTimeWidget
from core.models import Notification
from food.models import Holiday, Menu


@override_settings(TIME_ZONE='Asia/Tehran', USE_TZ=True)
class JalaliAdminFieldTests(SimpleTestCase):
    def test_date_parse(self):
        field = JalaliDateField()

        self.assertEqual(
            field.clean('1405/09/20'),
            date(2026, 12, 11),
        )

    def test_persian_date_digits(self):
        field = JalaliDateField()

        self.assertEqual(
            field.clean('۱۴۰۵/۰۹/۲۰'),
            date(2026, 12, 11),
        )

    def test_date_prepare_value(self):
        field = JalaliDateField()

        self.assertEqual(
            field.prepare_value(date(2026, 12, 11)),
            '1405/09/20',
        )

    def test_invalid_date(self):
        with self.assertRaises(ValidationError):
            JalaliDateField().clean('1404/12/30')

    def test_optional_date(self):
        self.assertIsNone(JalaliDateField(required=False).clean(''))

    def test_date_widget_render(self):
        widget = JalaliDatePickerWidget()

        html = widget.render(
            'date',
            date(2026, 12, 11),
        )

        self.assertIn('1405/09/20', html)
        self.assertIn('foodesk-jalali-date', html)

    def test_datetime_parse(self):
        field = JalaliDateTimeField()

        with timezone.override('Asia/Tehran'):
            result = field.clean(['1405/09/20', '16:45:00'])

        self.assertEqual(
            result.astimezone(UTC),
            datetime(2026, 12, 11, 13, 15, tzinfo=UTC),
        )

    def test_datetime_widget_render(self):
        widget = JalaliDateTimeWidget()
        value = datetime(2026, 12, 11, 13, 15, tzinfo=UTC)

        with timezone.override('Asia/Tehran'):
            html = widget.render('starts_at', value)

        self.assertIn('1405/09/20', html)
        self.assertIn('16:45:00', html)
        self.assertIn('starts_at_0', html)
        self.assertIn('starts_at_1', html)

    def test_datetime_round_trip(self):
        field = JalaliDateTimeField()
        initial = datetime(2026, 12, 11, 13, 15, tzinfo=UTC)

        with timezone.override('Asia/Tehran'):
            result = field.clean(['1405/09/20', '16:45:00'])

            self.assertEqual(result, initial)
            self.assertFalse(
                field.has_changed(
                    initial,
                    ['1405/09/20', '16:45:00'],
                )
            )

    def test_optional_datetime(self):
        field = JalaliDateTimeField(required=False)
        self.assertIsNone(field.clean(['', '']))

    def test_partial_datetime_is_invalid(self):
        field = JalaliDateTimeField(required=False)

        for value in (['1405/09/20', ''], ['', '16:45:00']):
            with self.subTest(value=value), self.assertRaises(ValidationError):
                field.clean(value)

    def test_invalid_time(self):
        with self.assertRaises(ValidationError):
            JalaliDateTimeField().clean(['1405/09/20', '25:00:00'])

    def test_disabled_datetime(self):
        field = JalaliDateTimeField(disabled=True)
        initial = datetime(2026, 12, 11, 13, 15, tzinfo=UTC)

        with timezone.override('Asia/Tehran'):
            self.assertEqual(field.clean(initial), initial)


class JalaliAdminIntegrationTests(SimpleTestCase):
    def setUp(self):
        self.request = RequestFactory().get('/admin/')
        self.request.user = get_user_model()(
            is_active=True,
            is_staff=True,
            is_superuser=True,
        )

    def test_menu_admin_uses_jalali_date(self):
        model_admin = admin.site.get_model_admin(Menu)

        field = model_admin.formfield_for_dbfield(
            Menu._meta.get_field('date'),
            self.request,
        )

        self.assertIsInstance(field, JalaliDateField)
        self.assertIsInstance(field.widget, JalaliDatePickerWidget)

    def test_notification_admin_uses_jalali_datetime(self):
        model_admin = admin.site.get_model_admin(Notification)

        for name in ('starts_at', 'expires_at'):
            with self.subTest(name=name):
                field = model_admin.formfield_for_dbfield(
                    Notification._meta.get_field(name),
                    self.request,
                )

                self.assertIsInstance(field, JalaliDateTimeField)
                self.assertIsInstance(field.widget, JalaliDateTimeWidget)

    def test_holiday_preserves_custom_form(self):
        model_admin = admin.site.get_model_admin(Holiday)
        form = model_admin.form

        self.assertIsInstance(
            form.base_fields['date'],
            JalaliDateField,
        )

    def test_datepicker_static_files_are_discoverable(self):
        for name in (
            'js/admin/jalali-datepicker.js',
            'css/admin/jalali-datepicker.css',
        ):
            with self.subTest(name=name):
                self.assertIsNotNone(finders.find(name))
