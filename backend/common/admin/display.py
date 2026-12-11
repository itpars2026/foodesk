from django.contrib import admin
from django.contrib.admin.utils import get_fields_from_path
from django.db import models

from common.jalali import format_jalali_date, format_jalali_datetime


def jalali_column(model, field_path, *, description=None):
    """Create a sortable admin column for a date or datetime field."""
    field = get_fields_from_path(model, field_path)[-1]

    if not isinstance(field, models.DateField):
        raise TypeError(f'{field_path} is not a date field')

    formatter = format_jalali_datetime if isinstance(field, models.DateTimeField) else format_jalali_date

    @admin.display(description=description or field.verbose_name, ordering=field_path)
    def display_value(self, obj):
        value = obj

        for part in field_path.split('__'):
            if value is None:
                return None

            value = getattr(value, part)

        return formatter(value) if value is not None else None

    display_value.__name__ = f'jalali_{field_path.replace("__", "_")}'

    return display_value
