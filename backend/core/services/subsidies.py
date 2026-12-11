from django.conf import settings
from django.db import transaction
from django.utils import timezone

from datetime import datetime, time

import jdatetime

from common.datetime import local_datetime, local_now
from common.jalali import current_and_next_jalali_month

from ..models import MonthlySubsidyPreference
from ..validators import validate_subsidy_change


def subsidy_deadline(year: int, month: int, cutoff_hour: int = 10):
    if not 0 <= cutoff_hour <= 23:
        raise ValueError('Invalid cutoff hour')
    deadline_day = jdatetime.date(year, month, settings.MONTHLY_SUBSIDY_CUTOFF_DAY).togregorian()

    return timezone.make_aware(
        datetime.combine(deadline_day, time(hour=cutoff_hour)),
        timezone.get_default_timezone(),
    )


def can_change_subsidy(year: int, month: int, *, now=None, cutoff_hour=10):
    now = local_datetime(now) if now is not None else local_now()
    return (year, month) in current_and_next_jalali_month(now) and now < subsidy_deadline(year, month, cutoff_hour)


def effective_subsidy(profile, year: int, month: int):
    """Missing preference means subsidy is enabled; no default rows are created."""
    value = (
        MonthlySubsidyPreference.objects.for_profile(profile)
        .for_month(year, month)
        .values_list('receive_subsidy', flat=True)
        .first()
    )
    return True if value is None else value


@transaction.atomic
def set_monthly_subsidy(profile, year: int, month: int, receive_subsidy: bool, *, now=None):
    validate_subsidy_change(year, month, receive_subsidy, now=now)
    preference, _ = MonthlySubsidyPreference.objects.update_or_create(
        profile=profile,
        jalali_year=year,
        jalali_month=month,
        defaults={'receive_subsidy': receive_subsidy},
    )
    return preference
