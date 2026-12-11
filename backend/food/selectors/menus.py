from datetime import timedelta

from food.models import Menu, Reservation
from food.selectors.reservations import history_revision_queryset


def weekly_menus(user, start_date):
    from django.db.models import (
        Case,
        CharField,
        Exists,
        OuterRef,
        Prefetch,
        Subquery,
        Value,
        When,
    )

    from food.models import FoodPrice, Holiday, PricingPeriod

    end_date = start_date + timedelta(days=6)

    active_holidays = Holiday.objects.filter(
        date=OuterRef('date'),
        is_active=True,
    )

    pricing_periods = PricingPeriod.objects.covering_date(OuterRef('date'))

    locked_periods = pricing_periods.locked()

    monthly_food_prices = (
        FoodPrice.objects.covering_date(OuterRef('date'))
        .in_locked_period()
        .filter(food_id=OuterRef('food_id'))
        .order_by()
    )

    return (
        Menu.objects.between(start_date, end_date)
        .annotate(active_holiday_description=Subquery(active_holidays.values('description')[:1]))
        .annotate(
            monthly_food_price=Subquery(
                monthly_food_prices.values('total_price')[:1],
            ),
        )
        .annotate(
            pricing_status=Case(
                When(
                    ~Exists(pricing_periods),
                    then=Value('period_missing'),
                ),
                When(
                    ~Exists(locked_periods),
                    then=Value('period_unlocked'),
                ),
                When(
                    monthly_food_price__isnull=True,
                    then=Value('price_missing'),
                ),
                default=Value('ready'),
                output_field=CharField(),
            ),
        )
        .select_related('food', 'category')
        .prefetch_related(
            Prefetch(
                'reservations',
                queryset=(
                    Reservation.objects.for_user(user).prefetch_related(
                        Prefetch(
                            'items',
                            queryset=history_revision_queryset(),
                            to_attr='history_read_items',
                        ),
                    )
                ),
                to_attr='weekly_user_reservations',
            ),
        )
        .order_by('date', 'category__sort_order', 'category_id')
    )


def weekly_reservation_windows(menus, cutoff_hour):
    """Calculate read-only booking availability using one holiday query."""
    from django.utils import timezone

    from datetime import datetime, time

    from food.models import Holiday, MenuStatus
    from food.services.deadlines import _local_now

    now = _local_now()
    today = now.date()

    candidates = {
        menu.date
        for menu in menus
        if (
            menu.pricing_status == 'ready'
            and menu.effective_status == MenuStatus.AVAILABLE
            and menu.date > today
            and menu.date.weekday() != 4
        )
    }

    if not candidates:
        return {}

    holidays = set(Holiday.objects.active().between(today, max(candidates)).values_list('date', flat=True))

    def working_day(day):
        return day.weekday() != 4 and day not in holidays

    result = {}

    for day in candidates:
        if not working_day(day):
            result[day] = False
            continue

        previous = day - timedelta(days=1)

        while previous >= today and not working_day(previous):
            previous -= timedelta(days=1)

        if previous < today:
            result[day] = False
            continue

        deadline = timezone.make_aware(
            datetime.combine(previous, time(hour=cutoff_hour)),
            timezone.get_default_timezone(),
        )

        result[day] = now < deadline

    return result


def monthly_reservation_pricing(year: int, month: int) -> dict:
    """Read employee-visible monthly prices from one database snapshot."""

    from django.contrib.postgres.expressions import ArraySubquery
    from django.db.models import OuterRef
    from django.db.models.functions import JSONObject

    from food.models import DrinkPrice, PricingPeriod, SidePrice

    sides = (
        SidePrice.objects.for_period_id(OuterRef('pk'))
        .in_locked_period()
        .order_by('side_id')
        .values(
            data=JSONObject(
                id='side_id',
                price='price',
            ),
        )
    )

    drinks = (
        DrinkPrice.objects.for_period_id(OuterRef('pk'))
        .in_locked_period()
        .order_by('drink_id')
        .values(
            data=JSONObject(
                id='drink_id',
                price='price',
            ),
        )
    )

    period = (
        PricingPeriod.objects.for_month(year, month)
        .annotate(
            monthly_sides=ArraySubquery(sides),
            monthly_drinks=ArraySubquery(drinks),
        )
        .values(
            'is_locked',
            'monthly_sides',
            'monthly_drinks',
        )
        .first()
    )

    result = {
        'jalali_year': year,
        'jalali_month': month,
        'pricing_status': 'period_missing',
        'sides': [],
        'drinks': [],
    }

    if period is None:
        return result

    if not period['is_locked']:
        result['pricing_status'] = 'period_unlocked'
        return result

    result.update(
        pricing_status='ready',
        sides=period['monthly_sides'],
        drinks=period['monthly_drinks'],
    )

    return result
