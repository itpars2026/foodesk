from django import forms
from django.conf import settings
from django.utils import timezone

from datetime import date, datetime
from typing import ClassVar

from common.jalali import format_jalali_date


class JalaliDatePickerWidget(forms.TextInput):
    class Media:
        css: ClassVar[dict[str, tuple[str, ...]]] = {
            'all': ('css/admin/jalali-datepicker.css',),
        }
        js = ('js/admin/jalali-datepicker.js',)

    def __init__(self, attrs=None):
        attrs = dict(attrs or {})
        extra_classes = attrs.pop('class', '')

        defaults = {
            'class': f'foodesk-jalali-date {extra_classes}'.strip(),
            'placeholder': '1405/09/05',
            'autocomplete': 'off',
            'dir': 'ltr',
            'inputmode': 'numeric',
            'data-jalali-time-zone': settings.TIME_ZONE,
        }

        defaults.update(attrs)
        super().__init__(attrs=defaults)

    def format_value(self, value):
        if isinstance(value, datetime):
            value = value.date()

        if isinstance(value, date):
            value = format_jalali_date(value)

        return super().format_value(value)


class JalaliTimeWidget(forms.TimeInput):
    """Preserve fractional seconds when rendering existing timestamps."""

    supports_microseconds = True

    def format_value(self, value):
        if hasattr(value, 'microsecond'):
            precision = 'microseconds' if value.microsecond else 'seconds'

            return value.isoformat(timespec=precision)

        return super().format_value(value)


class JalaliDateTimeWidget(forms.SplitDateTimeWidget):
    """Split Jalali date and local time without precision loss."""

    supports_microseconds = True

    def __init__(self, attrs=None):
        super().__init__(attrs=attrs)

        self.widgets[0] = JalaliDatePickerWidget(attrs=attrs)

        self.widgets[1] = JalaliTimeWidget(
            attrs={
                **(attrs or {}),
                'dir': 'ltr',
                'placeholder': 'HH:MM:SS',
                'autocomplete': 'off',
            },
            format='%H:%M:%S',
        )

    def decompress(self, value):
        if value:
            if timezone.is_aware(value):
                value = timezone.localtime(
                    value,
                    timezone.get_default_timezone(),
                )

            return [value.date(), value.time()]

        return [None, None]
