from django import forms
from django.utils import timezone

from datetime import date, datetime

from common.admin.widgets import JalaliDatePickerWidget, JalaliDateTimeWidget
from common.jalali import format_jalali_date, parse_jalali_date
from common.text import normalize_digits


class JalaliDateField(forms.DateField):
    widget = JalaliDatePickerWidget

    def prepare_value(self, value):
        if isinstance(value, datetime):
            value = value.date()

        if isinstance(value, date):
            return format_jalali_date(value)

        return value

    def to_python(self, value):
        if value in self.empty_values:
            return None

        if isinstance(value, datetime):
            return value.date()

        if isinstance(value, date):
            return value

        try:
            return parse_jalali_date(str(value))
        except (ValueError, TypeError) as exc:
            raise forms.ValidationError('تاریخ شمسی معتبر وارد کنید. مثال: 1405/09/05', code='invalid') from exc


class JalaliTimeField(forms.TimeField):
    """Accept Persian and Arabic digits and fractional seconds."""

    def to_python(self, value):
        if isinstance(value, str):
            value = normalize_digits(value)

        return super().to_python(value)


class JalaliDateTimeField(forms.SplitDateTimeField):
    widget = JalaliDateTimeWidget

    def __init__(self, **kwargs):
        super().__init__(**kwargs)

        date_field, time_field = self.fields

        self.fields = (
            JalaliDateField(
                required=date_field.required,
                disabled=date_field.disabled,
                localize=date_field.localize,
                error_messages={
                    'incomplete': date_field.error_messages['incomplete'],
                },
            ),
            JalaliTimeField(
                required=time_field.required,
                disabled=time_field.disabled,
                localize=time_field.localize,
                error_messages={
                    'incomplete': time_field.error_messages['incomplete'],
                },
                input_formats=(
                    '%H:%M',
                    '%H:%M:%S',
                    '%H:%M:%S.%f',
                ),
            ),
        )

    def compress(self, data_list):
        with timezone.override(timezone.get_default_timezone()):
            return super().compress(data_list)
