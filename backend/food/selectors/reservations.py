from django.db.models import Prefetch

from food.models import (
    Reservation,
    ReservationDrinkItem,
    ReservationItem,
    ReservationSideItem,
)


def user_reservations(user):
    return (
        Reservation.objects.for_user(user)
        .select_related('menu__food', 'menu__category', 'user')
        .prefetch_related(
            'items__side',
            'items__drink',
            'items__side_items__side',
            'items__drink_items__drink',
        )
    )


def history_revision_queryset():
    """Load all revision details with bounded SQL queries."""
    return ReservationItem.objects.select_related(
        'side',
        'drink',
    ).prefetch_related(
        Prefetch(
            'side_items',
            queryset=ReservationSideItem.objects.select_related('side'),
        ),
        Prefetch(
            'drink_items',
            queryset=ReservationDrinkItem.objects.select_related('drink'),
        ),
    )


def user_reservation_history(user):
    """Load an isolated read snapshot of a user's complete history."""
    revisions = history_revision_queryset()

    return (
        Reservation.objects.for_user(user)
        .select_related('menu__food', 'menu__category', 'user')
        .prefetch_related(
            Prefetch(
                'items',
                queryset=revisions,
                to_attr='history_read_items',
            ),
        )
    )


def created_reservations_for_response(user, reservations):
    """Load only newly created reservations in their original order."""
    reservation_ids = [reservation.pk for reservation in reservations]

    if not reservation_ids:
        return []

    loaded = {
        reservation.pk: reservation
        for reservation in user_reservation_history(user).filter(pk__in=reservation_ids).order_by()
    }

    return [loaded[pk] for pk in reservation_ids]
