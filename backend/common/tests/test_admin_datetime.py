from django import forms
from django.core.exceptions import ValidationError
from django.test import SimpleTestCase, override_settings
from django.utils import timezone

from datetime import UTC, date, datetime, time

from common.admin.fields import JalaliDateTimeField
from common.admin.widgets import (
    JalaliDatePickerWidget,
    JalaliDateTimeWidget,
    JalaliTimeWidget,
)


class DateTimeTestForm(forms.Form):
    timestamp = JalaliDateTimeField()


@override_settings(TIME_ZONE='Asia/Tehran', USE_TZ=True)
class JalaliAdminDateTimeTests(SimpleTestCase):
    def setUp(self):
        self.field = JalaliDateTimeField()

        self.timestamp = datetime(
            2026,
            12,
            11,
            13,
            15,
            0,
            123456,
            tzinfo=UTC,
        )

    def test_microseconds_widget_support(self):
        self.assertTrue(JalaliDateTimeWidget.supports_microseconds)
        self.assertTrue(JalaliTimeWidget.supports_microseconds)

    def test_time_widget_precision(self):
        widget = JalaliTimeWidget()
        for value, expected in (
            (time(16, 45), '16:45:00'),
            (time(16, 45, 0, 123456), '16:45:00.123456'),
        ):
            with self.subTest(value=value):
                self.assertEqual(widget.format_value(value), expected)

    def test_time_field_formats(self):
        for value, microsecond in (
            ('16:45', 0),
            ('16:45:00', 0),
            ('16:45:00.123456', 123456),
            ('۱۶:۴۵:۰۰.۱۲۳۴۵۶', 123456),  # noqa: RUF001
            ('١٦:٤٥:٠٠.١٢٣٤٥٦', 123456),  # noqa: RUF001
        ):
            with self.subTest(value=value):
                result = self.field.clean(['1405/09/20', value])
                self.assertEqual(result.astimezone(UTC), self.timestamp.replace(microsecond=microsecond))

    def test_invalid_times(self):
        for value in ('16:45:00.1234567', '25:45:00'):
            with self.subTest(value=value), self.assertRaises(ValidationError):
                self.field.clean(['1405/09/20', value])

    def test_configured_timezone_widget(self):
        with timezone.override('UTC'):
            value = self.field.widget.decompress(self.timestamp)

        self.assertEqual(
            value,
            [
                date(2026, 12, 11),
                time(16, 45, 0, 123456),
            ],
        )

    def test_configured_timezone_field(self):
        with timezone.override('UTC'):
            value = self.field.clean(['1405/09/20', '16:45:00.123456'])

        self.assertEqual(
            value.astimezone(UTC),
            self.timestamp,
        )

    @override_settings(TIME_ZONE='UTC')
    def test_timezone_not_hardcoded(self):
        value = self.field.clean(['1405/09/20', '13:15:00.123456'])

        self.assertEqual(value, self.timestamp)

    def test_midnight_boundary(self):
        timestamp = datetime(
            2026,
            12,
            10,
            21,
            0,
            tzinfo=UTC,
        )

        self.assertEqual(
            self.field.widget.decompress(timestamp),
            [
                date(2026, 12, 11),
                time(0, 30),
            ],
        )

    def test_microseconds_round_trip(self):
        date_value, time_value = self.field.widget.decompress(self.timestamp)

        value = self.field.clean(
            [
                self.field.widget.widgets[0].format_value(date_value),
                self.field.widget.widgets[1].format_value(time_value),
            ]
        )

        self.assertEqual(
            value.astimezone(UTC),
            self.timestamp,
        )

    def test_microsecond_change_detection(self):
        for value, changed in (('16:45:00.123456', False), ('16:45:00.123457', True)):
            with self.subTest(value=value):
                self.assertEqual(self.field.has_changed(self.timestamp, ['1405/09/20', value]), changed)

    def test_form_initial_preserves_microseconds(self):
        form = DateTimeTestForm(initial={'timestamp': self.timestamp})

        html = str(form['timestamp'])

        self.assertIn('1405/09/20', html)
        self.assertIn('16:45:00.123456', html)

    def test_bound_form_preserves_microseconds(self):
        form = DateTimeTestForm(
            data={
                'timestamp_0': '1405/09/20',
                'timestamp_1': '16:45:00.123456',
            },
            initial={
                'timestamp': self.timestamp,
            },
        )

        self.assertTrue(
            form.is_valid(),
            form.errors,
        )

        self.assertEqual(
            form.cleaned_data['timestamp'].astimezone(UTC),
            self.timestamp,
        )

        self.assertNotIn(
            'timestamp',
            form.changed_data,
        )

    def test_disabled_field_preserves_microseconds(self):
        form = DateTimeTestForm(
            data={
                'timestamp_0': '1405/09/21',
                'timestamp_1': '10:00',
            },
            initial={
                'timestamp': self.timestamp,
            },
        )

        form.fields['timestamp'].disabled = True

        self.assertTrue(
            form.is_valid(),
            form.errors,
        )

        self.assertEqual(
            form.cleaned_data['timestamp'].astimezone(UTC),
            self.timestamp,
        )

    def test_datepicker_timezone_attribute(self):
        widget = JalaliDatePickerWidget()

        self.assertEqual(
            widget.attrs['data-jalali-time-zone'],
            'Asia/Tehran',
        )

    @override_settings(TIME_ZONE='UTC')
    def test_datepicker_timezone_is_configurable(self):
        widget = JalaliDatePickerWidget()

        self.assertEqual(
            widget.attrs['data-jalali-time-zone'],
            'UTC',
        )

    def test_split_widget_timezone_attribute(self):
        widget = JalaliDateTimeWidget()

        self.assertEqual(
            widget.widgets[0].attrs['data-jalali-time-zone'],
            'Asia/Tehran',
        )
