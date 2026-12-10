from datetime import timedelta

from food.models import Menu


def weekly_menus(user, start_date):
    from django.db.models import (
        Case,
        CharField,
        Exists,
        OuterRef,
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

    pricing_periods = PricingPeriod.objects.filter(
        gregorian_start__lte=OuterRef('date'),
        gregorian_end_exclusive__gt=OuterRef('date'),
    )

    locked_periods = pricing_periods.filter(is_locked=True)

    monthly_food_prices = FoodPrice.objects.filter(
        period__gregorian_start__lte=OuterRef('date'),
        period__gregorian_end_exclusive__gt=OuterRef('date'),
        period__is_locked=True,
        food_id=OuterRef('food_id'),
    ).order_by()

    return (
        Menu.objects.filter(date__range=(start_date, end_date))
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
            'reservations__items',
        )
        .order_by('date', 'category__sort_order', 'category_id')
    )


def monthly_reservation_pricing(year: int, month: int) -> dict:
    """Read employee-visible monthly prices from one database snapshot."""

    from django.contrib.postgres.expressions import ArraySubquery
    from django.db.models import OuterRef
    from django.db.models.functions import JSONObject

    from food.models import DrinkPrice, PricingPeriod, SidePrice

    sides = (
        SidePrice.objects.filter(
            period_id=OuterRef('pk'),
            period__is_locked=True,
        )
        .order_by('side_id')
        .values(
            data=JSONObject(
                id='side_id',
                price='price',
            ),
        )
    )

    drinks = (
        DrinkPrice.objects.filter(
            period_id=OuterRef('pk'),
            period__is_locked=True,
        )
        .order_by('drink_id')
        .values(
            data=JSONObject(
                id='drink_id',
                price='price',
            ),
        )
    )

    period = (
        PricingPeriod.objects.filter(
            jalali_year=year,
            jalali_month=month,
        )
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
