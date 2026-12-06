from django.db import connection, transaction
from django.dispatch import receiver

from core.notifications.system import deactivate_system_notification, publish_system_notification
from food.jalali import format_jalali_date
from food.models import Holiday
from food.signals import holiday_changed, holiday_deleted
from food.validators import validate_holiday_notification_payload

HOLIDAY_NOTIFICATION_LOCK_NAMESPACE = 460021


@transaction.atomic
def sync_holiday_notifications(holiday_id: int) -> None:
    day = Holiday.objects.filter(pk=holiday_id).values_list('date', flat=True).first()

    if day is None:
        return

    with connection.cursor() as cursor:
        cursor.execute(
            'SELECT pg_advisory_xact_lock(%s, %s)',
            [HOLIDAY_NOTIFICATION_LOCK_NAMESPACE, day.toordinal()],
        )

    holidays = list(Holiday.objects.filter(date=day).order_by('-pk'))

    if not holidays:
        return

    active = next(
        (holiday for holiday in holidays if holiday.is_active),
        None,
    )

    latest = active if active is not None else holidays[0]
    date_label = format_jalali_date(day)

    for holiday in holidays:
        if active is None or holiday.pk != active.pk:
            deactivate_system_notification(
                event_key=f'holiday:{holiday.pk}',
            )

        if active is not None or holiday.pk != latest.pk:
            deactivate_system_notification(
                event_key=f'holiday-cancelled:{holiday.pk}',
            )

    if active is not None:
        publish_system_notification(
            event_key=f'holiday:{active.pk}',
            title='اطلاعیه تعطیلی',
            message=(f'روز {date_label} تعطیل اعلام شده است. {active.description}').strip(),
            send_to_all=True,
        )
        return

    publish_system_notification(
        event_key=f'holiday-cancelled:{latest.pk}',
        title='اطلاعیه لغو تعطیلی سازمانی',
        message=(
            f'تعطیلی سازمانی روز {date_label} لغو شد. '
            'رزروهایی که به دلیل این تعطیلی به‌صورت خودکار لغو شده بودند، '
            'به وضعیت رزرو شده بازگردانده شدند.'
        ),
        send_to_all=True,
    )


@receiver(holiday_changed, dispatch_uid='foodesk_food_holiday_changed_notification')
def notify_holiday_changed(sender, holiday_id, date_label, description, **kwargs):
    validate_holiday_notification_payload(
        holiday_id=holiday_id,
        date_label=date_label,
    )
    sync_holiday_notifications(holiday_id)


@receiver(holiday_deleted, dispatch_uid='foodesk_food_holiday_deleted_notification')
def notify_holiday_deleted(sender, holiday_id, date_label=None, **kwargs):
    if not holiday_id:
        return

    sync_holiday_notifications(holiday_id)
