from food.models import Drink, Menu, ReservationItem, Side


class ReservationPricing:
    """Manage current catalog prices and historical snapshots."""

    @staticmethod
    def current(menu: Menu, side: Side | None, drink: Drink | None) -> dict:
        return {
            'food_price': menu.food.total_price,
            'side_price': side.price if side else 0,
            'drink_price': drink.price if drink else 0,
        }

    @staticmethod
    def snapshot(previous: ReservationItem) -> dict:
        return {
            'food_price': previous.food_price,
            'side_price': previous.side_price,
            'drink_price': previous.drink_price,
        }
