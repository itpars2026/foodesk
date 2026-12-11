from django.core.exceptions import FieldDoesNotExist
from django.db import models
from django.utils.html import conditional_escape

from common.jalali import format_jalali_date, format_jalali_datetime


def jalali_readonly_contents(readonly_field):
    """Render date fields without modifying admin form permissions."""
    model_admin = readonly_field.model_admin

    if not getattr(model_admin, 'jalali_readonly_enabled', False):
        return readonly_field.contents()

    field_name = readonly_field.field['field']

    if not isinstance(field_name, str):
        return readonly_field.contents()

    instance = readonly_field.form.instance

    try:
        model_field = instance._meta.get_field(field_name)
    except FieldDoesNotExist:
        return readonly_field.contents()

    if not isinstance(model_field, models.DateField):
        return readonly_field.contents()

    if model_field.choices:
        return readonly_field.contents()

    value = getattr(instance, model_field.attname)

    if value is None:
        return conditional_escape(readonly_field.empty_value_display)

    formatter = format_jalali_datetime if isinstance(model_field, models.DateTimeField) else format_jalali_date

    return conditional_escape(formatter(value))
