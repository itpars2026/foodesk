"""Read-only monthly reservation spending summary."""

from django.utils import timezone

import jdatetime

from food.models import Reservation, ReservationItem


def current_month_wallet(queryset):
    """Calculate spending using the Jalali month of the menu date."""
    today = timezone.localdate()
    jalali_today = jdatetime.date.fromgregorian(date=today)
    year = jalali_today.year
    month = jalali_today.month

    start = jdatetime.date(year, month, 1).togregorian()

    if month == 12:
        end = jdatetime.date(year + 1, 1, 1).togregorian()
    else:
        end = jdatetime.date(year, month + 1, 1).togregorian()

    eligible_reservations = (
        queryset.filter(
            menu__date__gte=start,
            menu__date__lt=end,
            status=Reservation.Status.RESERVED,
        )
        .select_related(None)
        .prefetch_related(None)
        .order_by()
        .values('pk')
    )

    current_items = (
        ReservationItem.objects.active()
        .filter(reservation_id__in=eligible_reservations)
        .prefetch_related(
            'side_items',
            'drink_items',
        )
        .order_by()
    )

    amount = 0
    count = 0

    for item in current_items:
        amount += item.total_price
        count += 1

    return {
        'month': f'{year:04d}-{month:02d}',
        'spent_toman': amount,
        'reservation_count': count,
    }
