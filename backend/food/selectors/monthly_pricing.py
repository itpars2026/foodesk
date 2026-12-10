"""Read-only queries for monthly pricing management."""

from django.contrib.postgres.expressions import ArraySubquery
from django.db.models import Exists, OuterRef
from django.db.models.functions import JSONObject

from food.models import (
    DrinkPrice,
    FoodPrice,
    PricingAuditLog,
    PricingPeriod,
    Reservation,
    SidePrice,
)


def pricing_periods():
    reservations = Reservation.objects.filter(
        menu__date__gte=OuterRef('gregorian_start'),
        menu__date__lt=OuterRef('gregorian_end_exclusive'),
    )

    return PricingPeriod.objects.annotate(
        has_reservations=Exists(reservations),
    ).order_by(
        '-jalali_year',
        '-jalali_month',
    )


def pricing_period_details():
    foods = (
        FoodPrice.objects.filter(
            period_id=OuterRef('pk'),
        )
        .order_by('food_id')
        .values(
            data=JSONObject(
                food_id='food_id',
                price='price',
                container_price='container_price',
                total_price='total_price',
            ),
        )
    )

    sides = (
        SidePrice.objects.filter(
            period_id=OuterRef('pk'),
        )
        .order_by('side_id')
        .values(
            data=JSONObject(
                side_id='side_id',
                price='price',
            ),
        )
    )

    drinks = (
        DrinkPrice.objects.filter(
            period_id=OuterRef('pk'),
        )
        .order_by('drink_id')
        .values(
            data=JSONObject(
                drink_id='drink_id',
                price='price',
            ),
        )
    )

    return pricing_periods().annotate(
        foods=ArraySubquery(foods),
        sides=ArraySubquery(sides),
        drinks=ArraySubquery(drinks),
    )


def pricing_period_audit(period_id: int):
    return PricingAuditLog.objects.filter(
        period_id=period_id,
    ).order_by(
        '-datetime_created',
        '-pk',
    )
