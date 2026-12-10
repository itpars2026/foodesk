from rest_framework.exceptions import ValidationError

from django.db.models import Q

from datetime import date

from food.models import (
    Drink,
    DrinkPrice,
    FoodPrice,
    Menu,
    PricingPeriod,
    ReservationItem,
    Side,
    SidePrice,
)
from food.validators import MAX_PRICE


class ReservationPricing:
    """Resolve reservation prices and preserve historical snapshots."""

    @staticmethod
    def snapshot(previous: ReservationItem) -> dict:
        return {
            'food_price': previous.food_price,
            'side_price': previous.side_price,
            'drink_price': previous.drink_price,
        }

    @staticmethod
    def lock_periods(
        menus: list[Menu],
    ) -> dict[date, PricingPeriod]:
        """Lock pricing periods in a stable order within the caller's transaction."""
        service_dates = sorted({menu.date for menu in menus})

        if not service_dates:
            return {}

        conditions = Q()

        for service_date in service_dates:
            conditions |= Q(
                gregorian_start__lte=service_date,
                gregorian_end_exclusive__gt=service_date,
            )

        periods = list(PricingPeriod.objects.select_for_update().filter(conditions).order_by('pk'))

        result = {}

        for service_date in service_dates:
            period = next(
                (
                    candidate
                    for candidate in periods
                    if candidate.gregorian_start <= service_date < candidate.gregorian_end_exclusive
                ),
                None,
            )

            if period is None:
                raise ValidationError({'menu': f'دوره قیمت‌گذاری تاریخ {service_date} تعریف نشده است.'})

            if not period.is_locked:
                raise ValidationError({'menu': f'قیمت‌های دوره {period} هنوز قفل نشده‌اند.'})

            result[service_date] = period

        return result

    @staticmethod
    def monthly(
        menu: Menu,
        period: PricingPeriod,
        side: Side | None,
        drink: Drink | None,
        *,
        side_selections: list[tuple[Side, int]],
        drink_selections: list[tuple[Drink, int]],
    ) -> tuple[
        dict[str, int],
        list[tuple[int, int, int]],
        list[tuple[int, int, int]],
    ]:
        """Resolve all unit prices from a locked service-month period."""

        if not period.is_locked or not (period.gregorian_start <= menu.date < period.gregorian_end_exclusive):
            raise ValidationError({'menu': 'دوره قیمت‌گذاری منو معتبر یا قفل‌شده نیست.'})

        food_price = (
            FoodPrice.objects.filter(
                period=period,
                food_id=menu.food_id,
            )
            .values_list('total_price', flat=True)
            .first()
        )

        if food_price is None:
            raise ValidationError({'menu': 'قیمت ماهانه غذای انتخاب‌شده تعریف نشده است.'})

        side_ids = {product.pk for product, _ in side_selections}

        drink_ids = {product.pk for product, _ in drink_selections}

        if side is not None:
            side_ids.add(side.pk)

        if drink is not None:
            drink_ids.add(drink.pk)

        side_prices = dict(
            SidePrice.objects.filter(
                period=period,
                side_id__in=side_ids,
            ).values_list('side_id', 'price')
        )

        drink_prices = dict(
            DrinkPrice.objects.filter(
                period=period,
                drink_id__in=drink_ids,
            ).values_list('drink_id', 'price')
        )

        if side_ids - side_prices.keys():
            raise ValidationError({'sides': 'قیمت ماهانه یک یا چند پیش‌غذا تعریف نشده است.'})

        if drink_ids - drink_prices.keys():
            raise ValidationError({'drinks': 'قیمت ماهانه یک یا چند نوشیدنی تعریف نشده است.'})

        prices = {
            'food_price': food_price,
            'side_price': side_prices[side.pk] if side is not None else 0,
            'drink_price': drink_prices[drink.pk] if drink is not None else 0,
        }

        side_rows = [(product.pk, quantity, side_prices[product.pk]) for product, quantity in side_selections]

        drink_rows = [(product.pk, quantity, drink_prices[product.pk]) for product, quantity in drink_selections]

        return prices, side_rows, drink_rows

    @staticmethod
    def validate_amounts(
        prices: dict[str, int],
        *,
        food_quantity: int,
        side_quantity: int,
        drink_quantity: int,
        side_rows: list[tuple[int, int, int]],
        drink_rows: list[tuple[int, int, int]],
    ) -> None:
        """Validate storage limits and the exact reservation total."""

        quantities = (
            ('food_quantity', food_quantity, 1),
            ('side_quantity', side_quantity, 0),
            ('drink_quantity', drink_quantity, 0),
        )

        for field, quantity, minimum in quantities:
            if type(quantity) is not int or not minimum <= quantity <= 32767:
                raise ValidationError({field: 'تعداد انتخاب‌شده خارج از محدوده مجاز است.'})

        for field, price in prices.items():
            if type(price) is not int or not 0 <= price <= MAX_PRICE:
                raise ValidationError({field: 'مبلغ خارج از محدوده عددی مجاز است.'})

        total = prices['food_price'] * food_quantity

        for field, rows in (
            ('sides', side_rows),
            ('drinks', drink_rows),
        ):
            for _, quantity, unit_price in rows:
                if type(quantity) is not int or not 1 <= quantity <= 2147483647:
                    raise ValidationError({field: 'تعداد انتخاب‌شده خارج از محدوده مجاز است.'})

                if type(unit_price) is not int or not 0 <= unit_price <= MAX_PRICE:
                    raise ValidationError({field: 'قیمت واحد خارج از محدوده عددی مجاز است.'})

                total += quantity * unit_price

        if total > MAX_PRICE:
            raise ValidationError({'total_price': 'مبلغ کل رزرو خارج از محدوده عددی مجاز است.'})
