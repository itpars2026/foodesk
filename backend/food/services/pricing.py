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


class _BatchMonthlyPrices:
    """Read prices for the menus and periods locked by one create operation."""

    def __init__(self, menus, periods, rows):
        period_ids = {period.pk for period in periods.values()}

        food_ids = {menu.food_id for menu in menus.values()}
        side_ids = set()
        drink_ids = set()

        for row in rows:
            for singular, plural, model, ids in (
                ('side', 'sides', Side, side_ids),
                ('drink', 'drinks', Drink, drink_ids),
            ):
                product = row.get(singular)

                if isinstance(product, model):
                    ids.add(product.pk)
                elif type(product) is int:
                    ids.add(product)

                entries = row.get(plural, ())

                if not isinstance(entries, (list, tuple)):
                    continue

                for entry in entries:
                    if not isinstance(entry, dict):
                        continue

                    product = entry.get(singular)

                    if isinstance(product, model):
                        ids.add(product.pk)

        self.food_prices = {
            (period_id, product_id): price
            for period_id, product_id, price in FoodPrice.objects.filter(
                period_id__in=period_ids,
                food_id__in=food_ids,
            ).values_list('period_id', 'food_id', 'total_price')
        }

        self.side_prices = {
            (period_id, product_id): price
            for period_id, product_id, price in SidePrice.objects.filter(
                period_id__in=period_ids,
                side_id__in=side_ids,
            ).values_list('period_id', 'side_id', 'price')
        }

        self.drink_prices = {
            (period_id, product_id): price
            for period_id, product_id, price in DrinkPrice.objects.filter(
                period_id__in=period_ids,
                drink_id__in=drink_ids,
            ).values_list('period_id', 'drink_id', 'price')
        }

        self.period_ids = period_ids
        self.food_ids = food_ids
        self.side_ids = side_ids
        self.drink_ids = drink_ids

    def covers(self, menu, period, side_ids, drink_ids):
        return (
            period.pk in self.period_ids
            and menu.food_id in self.food_ids
            and side_ids <= self.side_ids
            and drink_ids <= self.drink_ids
        )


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
        batch_prices: _BatchMonthlyPrices | None = None,
    ) -> tuple[
        dict[str, int],
        list[tuple[int, int, int]],
        list[tuple[int, int, int]],
    ]:
        """Resolve all unit prices from a locked service-month period."""

        if not period.is_locked or not (period.gregorian_start <= menu.date < period.gregorian_end_exclusive):
            raise ValidationError({'menu': 'دوره قیمت‌گذاری منو معتبر یا قفل‌شده نیست.'})

        side_ids = {product.pk for product, _ in side_selections}

        drink_ids = {product.pk for product, _ in drink_selections}

        if side is not None:
            side_ids.add(side.pk)

        if drink is not None:
            drink_ids.add(drink.pk)

        use_batch_prices = batch_prices is not None and batch_prices.covers(
            menu,
            period,
            side_ids,
            drink_ids,
        )

        if use_batch_prices:
            food_price = batch_prices.food_prices.get(
                (period.pk, menu.food_id),
            )
        else:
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

        if use_batch_prices:
            side_prices = {
                product_id: batch_prices.side_prices[(period.pk, product_id)]
                for product_id in side_ids
                if (period.pk, product_id) in batch_prices.side_prices
            }

            drink_prices = {
                product_id: batch_prices.drink_prices[(period.pk, product_id)]
                for product_id in drink_ids
                if (period.pk, product_id) in batch_prices.drink_prices
            }
        else:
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
