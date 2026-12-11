from django.contrib.admin import DateFieldListFilter
from django.db import models
from django.utils import timezone

from datetime import datetime, time, timedelta

import jdatetime

from common.datetime import local_now
from common.jalali import jalali_month_range


class JalaliDateListFilter(DateFieldListFilter):
    """Django date filter using Jalali month and year boundaries."""

    def __init__(self, field, request, params, model, model_admin, field_path):
        super().__init__(field, request, params, model, model_admin, field_path)

        today = local_now().date()
        tomorrow = today + timedelta(days=1)
        jalali_today = jdatetime.date.fromgregorian(date=today)

        month_start, month_end = jalali_month_range(jalali_today.year, jalali_today.month)
        year_start, _ = jalali_month_range(jalali_today.year, 1)
        year_end, _ = jalali_month_range(jalali_today.year + 1, 1)

        self.links = (
            ('همه تاریخ‌ها', {}),  # noqa: RUF001
            ('امروز', self.date_range(today, tomorrow)),
            ('۷ روز گذشته', self.date_range(today - timedelta(days=7), tomorrow)),  # noqa: RUF001
            ('این ماه', self.date_range(month_start, month_end)),
            ('امسال', self.date_range(year_start, year_end)),
        )

        if field.null:
            self.links += (
                ('بدون تاریخ', {self.lookup_kwarg_isnull: True}),
                ('دارای تاریخ', {self.lookup_kwarg_isnull: False}),
            )

    def boundary(self, day):
        if isinstance(self.field, models.DateTimeField):
            return timezone.make_aware(datetime.combine(day, time.min), timezone.get_default_timezone())

        return day

    def date_range(self, start, end):
        return {
            self.lookup_kwarg_since: self.boundary(start),
            self.lookup_kwarg_until: self.boundary(end),
        }
