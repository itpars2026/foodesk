from django.db import transaction
from django.db.models.signals import post_save
from django.dispatch import receiver

from common.jalali import format_jalali_date
from food.models import Holiday
from food.services.holiday_notifications import sync_holiday_notifications
from food.signals import holiday_changed, holiday_deleted
from food.validators import validate_holiday_notification_payload


@receiver(
    post_save,
    sender=Holiday,
    dispatch_uid='foodesk_holiday_post_save',
)
def emit_holiday_changed(sender, instance, using, **kwargs):
    holiday_id = instance.pk

    def publish_event():
        holiday = Holiday.objects.using(using).filter(pk=holiday_id, is_active=True).first()

        if holiday is None:
            return

        holiday_changed.send(
            sender=Holiday,
            holiday_id=holiday.pk,
            date_label=format_jalali_date(holiday.date),
            description=holiday.description,
        )

    transaction.on_commit(publish_event, using=using)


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
