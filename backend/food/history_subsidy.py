"""Shared monthly subsidy status for personal reservation history."""

from collections import defaultdict

import jdatetime

from core.models import MonthlySubsidyPreference
from food.models import Reservation


def history_subsidy_statuses(reservations, profile):
    """Return YYYY-MM -> subsidy status for months in reservation history."""
    month_active = defaultdict(bool)

    for reservation in reservations:
        date = jdatetime.date.fromgregorian(
            date=reservation.menu.date
        )
        key = (date.year, date.month)
        month_active.setdefault(key, False)

        if reservation.status != Reservation.Status.RESERVED:
            continue

        current = next(
            (
                item for item in reservation.items.all()
                if item.is_current
            ),
            None,
        )

        if current is not None and not current.is_cancelled:
            month_active[key] = True

    if not month_active:
        return {}

    preferences = {
        (year, month): enabled
        for year, month, enabled in (
            MonthlySubsidyPreference.objects.filter(
                profile=profile,
            ).values_list(
                'jalali_year',
                'jalali_month',
                'receive_subsidy',
            )
        )
    }

    result = {}
    for (year, month), active in month_active.items():
        key = f'{year:04d}-{month:02d}'

        if not active:
            status = 'بدون سفارش'
        elif preferences.get((year, month), True):
            status = 'دریافت یارانه'
        else:
            status = 'پرداخت آزاد'

        result[key] = status

    return result
