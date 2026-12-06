from django.db import transaction
from django.utils import timezone

from core.models import CustomUser, Notification, NotificationRecipient
from core.notifications.recipients import create_recipients
from core.validators import validate_system_notification_payload


@transaction.atomic
def publish_system_notification(
    *,
    event_key: str,
    title: str,
    message: str,
    send_to_all: bool = True,
    group_names: tuple[str, ...] = (),
    notification_type: str = Notification.NotificationType.INFO,
) -> Notification:

    # Guard clauses
    validate_system_notification_payload(
        event_key=event_key,
        title=title,
        message=message,
        send_to_all=send_to_all,
        group_names=group_names,
    )

    now = timezone.now()

    defaults = {
        'title': title,
        'message': message,
        'source': Notification.NotificationSource.SYSTEM,
        'notification_type': notification_type,
        'send_to_all': send_to_all,
        'is_active': True,
        'starts_at': now,
        'expires_at': None,
    }

    # Happy path
    notification, created = Notification.objects.select_for_update().get_or_create(
        event_key=event_key,
        defaults=defaults,
    )

    if not created:
        if notification.source != Notification.NotificationSource.SYSTEM:
            from django.core.exceptions import ValidationError

            raise ValidationError('کلید رویداد متعلق به اعلان سیستمی نیست.')

        updated_fields = []

        notification_fields = (
            'title',
            'message',
            'notification_type',
            'send_to_all',
            'is_active',
            'expires_at',
        )

        for field in notification_fields:
            value = defaults[field]

            if getattr(notification, field) == value:
                continue

            setattr(notification, field, value)
            updated_fields.append(field)

        if updated_fields:
            notification.starts_at = now
            updated_fields.extend(
                [
                    'starts_at',
                    'datetime_modified',
                ]
            )

            notification.save(update_fields=updated_fields)

            NotificationRecipient.objects.filter(
                notification=notification,
            ).update(
                read_at=None,
                datetime_modified=now,
            )

    users = CustomUser.objects.filter(is_active=True)

    if not send_to_all:
        users = users.filter(groups__name__in=group_names).distinct()

    create_recipients(notification, users)

    return notification


@transaction.atomic
def deactivate_system_notification(event_key: str) -> None:
    # Guard clause
    if not isinstance(event_key, str) or not event_key.strip():
        return

    # Happy path
    Notification.objects.filter(
        event_key=event_key,
        source=Notification.NotificationSource.SYSTEM,
        is_active=True,
    ).update(
        is_active=False,
        datetime_modified=timezone.now(),
    )
