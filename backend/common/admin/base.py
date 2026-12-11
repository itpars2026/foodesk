from django.db import models

from unfold.admin import ModelAdmin

from common.admin.fields import JalaliDateField, JalaliDateTimeField
from common.admin.widgets import JalaliDatePickerWidget, JalaliDateTimeWidget


class JalaliAdminMixin:
    """Use Jalali calendar fields at the Django admin boundary."""

    jalali_readonly_enabled = True

    def formfield_for_dbfield(self, db_field, request, **kwargs):
        if not db_field.choices:
            if isinstance(db_field, models.DateTimeField):
                kwargs.setdefault('form_class', JalaliDateTimeField)
                kwargs.setdefault('widget', JalaliDateTimeWidget)

            elif isinstance(db_field, models.DateField):
                kwargs.setdefault('form_class', JalaliDateField)
                kwargs.setdefault('widget', JalaliDatePickerWidget)

        return super().formfield_for_dbfield(
            db_field,
            request,
            **kwargs,
        )


class JalaliModelAdmin(JalaliAdminMixin, ModelAdmin):
    """Unfold model admin with shared Jalali calendar support."""
