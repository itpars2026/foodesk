from rest_framework.exceptions import ValidationError

from django.db import transaction
from django.utils import timezone

from food.models import Menu, Reservation, ReservationItem
from food.services import deadlines
from food.services.reservations import ReservationService


@transaction.atomic
def cancel_reservations_for_holiday(day, *, holiday_id: int) -> int:
    """Cancel every active reservation for a closed day."""

    menu_ids = list(Menu.objects.select_for_update().filter(date=day).order_by('pk').values_list('pk', flat=True))

    reservations = (
        Reservation.objects.select_for_update()
        .filter(
            menu_id__in=menu_ids,
            status=Reservation.Status.RESERVED,
        )
        .order_by('pk')
    )

    cancelled_count = 0

    for reservation in reservations:
        previous = reservation.items.select_for_update().filter(is_current=True).first()

        if previous is None:
            raise ValidationError(f'رزرو {reservation.pk} فاقد نسخه جاری است.')

        if previous.is_cancelled:
            raise ValidationError(f'وضعیت رزرو {reservation.pk} ناسازگار است.')

        ReservationService._create_revision(
            reservation,
            {
                'building': previous.building,
                'building_number_snapshot': previous.building_number_snapshot,
                'food_quantity': previous.food_quantity,
                'side': previous.side,
                'side_quantity': previous.side_quantity,
                'drink': previous.drink,
                'drink_quantity': previous.drink_quantity,
            },
            cancelled=True,
            holiday_id=holiday_id,
        )

        reservation.status = Reservation.Status.CANCELLED
        reservation.save(update_fields=('status', 'datetime_modified'))

        cancelled_count += 1

    return cancelled_count


@transaction.atomic
def restore_reservations_for_cancelled_holiday(
    holiday_id: int,
    *,
    cancelled_by,
) -> int:
    """Deactivate a past holiday and restore only its auto-cancelled reservations."""
    from food.models import (
        Holiday,
        ReservationDrinkItem,
        ReservationSideItem,
    )

    holiday = Holiday.objects.select_for_update().get(pk=holiday_id)

    if not holiday.is_active:
        raise ValidationError('این تعطیلی قبلاً لغو شده است.')

    if holiday.date >= deadlines._local_now().date():
        raise ValidationError('لغو تعطیلی فقط برای تاریخ‌های گذشته مجاز است.')

    menu_ids = list(
        Menu.objects.select_for_update().filter(date=holiday.date).order_by('pk').values_list('pk', flat=True)
    )

    reservations = (
        Reservation.objects.select_for_update()
        .filter(
            menu_id__in=menu_ids,
            status=Reservation.Status.CANCELLED,
        )
        .order_by('pk')
    )

    restored_count = 0

    for reservation in reservations:
        previous = reservation.items.select_for_update().filter(is_current=True).first()

        if previous is None:
            raise ValidationError(f'رزرو {reservation.pk} فاقد نسخه جاری است.')

        if not previous.is_cancelled or previous.cancelled_by_holiday_id != holiday.pk:
            continue

        side_rows = list(previous.side_items.values('side_id', 'quantity', 'unit_price'))
        drink_rows = list(previous.drink_items.values('drink_id', 'quantity', 'unit_price'))

        previous.is_current = False
        previous.save(update_fields=('is_current', 'datetime_modified'))

        restored = ReservationItem.objects.create(
            reservation=reservation,
            building_id=previous.building_id,
            building_number_snapshot=previous.building_number_snapshot,
            side_id=previous.side_id,
            drink_id=previous.drink_id,
            food_price=previous.food_price,
            side_price=previous.side_price,
            drink_price=previous.drink_price,
            food_quantity=previous.food_quantity,
            side_quantity=previous.side_quantity,
            drink_quantity=previous.drink_quantity,
            is_current=True,
            is_cancelled=False,
            is_sealed=False,
        )

        ReservationSideItem.objects.bulk_create(
            [
                ReservationSideItem(
                    reservation_item=restored,
                    side_id=row['side_id'],
                    quantity=row['quantity'],
                    unit_price=row['unit_price'],
                )
                for row in side_rows
            ]
        )

        ReservationDrinkItem.objects.bulk_create(
            [
                ReservationDrinkItem(
                    reservation_item=restored,
                    drink_id=row['drink_id'],
                    quantity=row['quantity'],
                    unit_price=row['unit_price'],
                )
                for row in drink_rows
            ]
        )

        restored.is_sealed = True
        restored.save(update_fields=('is_sealed',))

        reservation.status = Reservation.Status.RESERVED
        reservation.save(update_fields=('status', 'datetime_modified'))

        restored_count += 1

    Holiday.objects.filter(pk=holiday.pk, is_active=True).update(
        is_active=False,
        cancelled_by=cancelled_by,
        cancelled_at=timezone.now(),
        datetime_modified=timezone.now(),
    )

    from common.jalali import format_jalali_date
    from food.signals import holiday_deleted

    holiday_id_for_event = holiday.pk
    date_label = format_jalali_date(holiday.date)

    def publish_cancellation():
        holiday_deleted.send(
            sender=Holiday,
            holiday_id=holiday_id_for_event,
            date_label=date_label,
        )

    transaction.on_commit(publish_cancellation)

    return restored_count
