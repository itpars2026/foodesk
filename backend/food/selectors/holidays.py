from datetime import timedelta

from food.models import Holiday, Reservation, ReservationItem


def holiday_list(holiday_status):
    queryset = Holiday.objects.select_related(
        'created_by',
        'cancelled_by',
    ).order_by('-date', '-pk')

    if holiday_status == 'active':
        queryset = queryset.filter(is_active=True)
    elif holiday_status == 'cancelled':
        queryset = queryset.filter(is_active=False)

    return queryset


def holiday_preview_reservations(day):
    return Reservation.objects.filter(
        menu__date=day,
        status=Reservation.Status.RESERVED,
    ).select_related('menu__food')


def holiday_restore_items(holiday):
    return (
        ReservationItem.objects.filter(
            reservation__menu__date=holiday.date,
            reservation__status=Reservation.Status.CANCELLED,
            is_current=True,
            is_cancelled=True,
            cancelled_by_holiday_id=holiday.pk,
        )
        .select_related('reservation')
        .prefetch_related('side_items', 'drink_items')
    )


def weekly_holidays(start_date):
    end_date = start_date + timedelta(days=5)

    return (
        Holiday.objects.filter(
            date__range=(start_date, end_date),
            is_active=True,
        )
        .order_by('date')
        .values('date', 'description')
    )
