from datetime import timedelta

from food.models import Menu


def weekly_menus(user, start_date):
    from django.db.models import OuterRef, Subquery

    from food.models import Holiday

    end_date = start_date + timedelta(days=6)

    active_holidays = Holiday.objects.filter(
        date=OuterRef('date'),
        is_active=True,
    )

    return (
        Menu.objects.filter(date__range=(start_date, end_date))
        .annotate(active_holiday_description=Subquery(active_holidays.values('description')[:1]))
        .select_related('food', 'category')
        .prefetch_related(
            'reservations__items',
        )
        .order_by('date', 'category__sort_order', 'category_id')
    )
