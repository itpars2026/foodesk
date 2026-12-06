from food.models import Reservation


def user_reservations(user):
    return (
        Reservation.objects.filter(user=user)
        .select_related('menu__food', 'menu__category', 'user')
        .prefetch_related(
            'items__side',
            'items__drink',
            'items__side_items__side',
            'items__drink_items__drink',
        )
    )
