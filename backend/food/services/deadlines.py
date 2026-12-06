from rest_framework.exceptions import ValidationError

from django.utils import timezone

from datetime import datetime, time, timedelta

from food.models import Holiday, Menu


def _local_now():
    return timezone.localtime(timezone.now(), timezone.get_default_timezone())


def is_working_day(day) -> bool:
    # Friday = 4 in Python's weekday numbering.
    if day.weekday() == 4:
        return False
    return not Holiday.objects.filter(date=day, is_active=True).exists()


def reservation_deadline(menu: Menu, cutoff_hour: int) -> datetime:
    deadline_date = menu.date - timedelta(days=1)

    while not is_working_day(deadline_date):
        deadline_date -= timedelta(days=1)

    return timezone.make_aware(
        datetime.combine(deadline_date, time(hour=cutoff_hour)),
        timezone.get_default_timezone(),
    )


def is_reservation_window_open(menu: Menu, cutoff_hour: int) -> bool:
    if not is_working_day(menu.date):
        return False

    now = _local_now()
    return menu.date >= now.date() and now < reservation_deadline(menu, cutoff_hour)


def validate_reservation_window(menu: Menu, cutoff_hour: int) -> None:
    now = _local_now()

    if not is_working_day(menu.date):
        raise ValidationError({'menu': 'این روز تعطیل است و امکان رزرو غذا وجود ندارد.'})

    if menu.date < now.date():
        raise ValidationError({'menu': 'رزرو برای روزهای گذشته امکان‌پذیر نیست.'})
    if now >= reservation_deadline(menu, cutoff_hour):
        raise ValidationError({'menu': 'مهلت رزرو این روز به پایان رسیده است.'})
