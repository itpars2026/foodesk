"""Effective menu status derived from organizational holidays."""

from food.models import Holiday, MenuStatus

MENU_STATUS_LABELS = {
    MenuStatus.AVAILABLE: 'قابل رزرو',
    MenuStatus.RESERVED: 'رزرو شده',
    MenuStatus.CANCELLED: 'لغوشده',
    MenuStatus.HOLIDAY: 'تعطیل سازمانی',
}


def active_holiday_dates(start_date, end_date):
    return set(
        Holiday.objects.filter(
            date__range=(start_date, end_date),
            is_active=True,
        ).values_list('date', flat=True)
    )


def effective_menu_status(menu, holiday_dates=None):
    if holiday_dates is None and hasattr(menu, 'active_holiday_description'):
        is_holiday = menu.active_holiday_description is not None
    elif holiday_dates is None:
        is_holiday = Holiday.objects.filter(
            date=menu.date,
            is_active=True,
        ).exists()
    else:
        is_holiday = menu.date in holiday_dates

    return MenuStatus.HOLIDAY if is_holiday else menu.status


def menu_status_label(status):
    return MENU_STATUS_LABELS.get(status, status)
