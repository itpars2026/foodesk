from django.db.models import Prefetch

from datetime import timedelta

from food.models import Holiday, Reservation, ReservationItem


def holiday_list(holiday_status):
    queryset = Holiday.objects.select_related(
        'created_by',
        'cancelled_by',
    ).order_by('-date', '-pk')

    if holiday_status == 'active':
        queryset = queryset.active()
    elif holiday_status == 'cancelled':
        queryset = queryset.inactive()

    return queryset


def holiday_preview_reservations(day):
    current_items = ReservationItem.objects.active().prefetch_related(
        'side_items',
        'drink_items',
    )

    return (
        Reservation.objects.on_date(day)
        .reserved()
        .prefetch_related(
            Prefetch(
                'items',
                queryset=current_items,
                to_attr='holiday_preview_current_items',
            ),
        )
    )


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

    return Holiday.objects.between(start_date, end_date).active().order_by('date').values('date', 'description')
