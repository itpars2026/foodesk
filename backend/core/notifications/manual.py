from django.db import transaction

from core.models import CustomUser, Notification
from core.notifications.recipients import create_recipients
from core.validators import (
    validate_manual_notification,
    validate_notification_expiration,
    validate_notification_recipients,
    validate_notification_target_roles,
)


def get_notification(notification_id: int) -> Notification:
    return Notification.objects.select_for_update().get(pk=notification_id)


@transaction.atomic
def publish_manual_notification(notification_id: int) -> int:
    notification = get_notification(notification_id)

    # Guard clauses
    validate_manual_notification(notification.source)
    validate_notification_expiration(notification.expires_at)
    validate_notification_target_roles(
        send_to_all=notification.send_to_all,
        has_target_roles=notification.target_roles.exists(),
    )

    users = CustomUser.objects.filter(is_active=True)

    if not notification.send_to_all:
        group_ids = notification.target_roles.values_list('group_id', flat=True)
        users = users.filter(groups__id__in=group_ids).distinct()

    user_count = users.count()
    validate_notification_recipients(user_count > 0)

    # Happy path
    create_recipients(notification, users)

    if not notification.is_active:
        notification.is_active = True
        notification.save(
            update_fields=['is_active', 'datetime_modified'],
        )

    return user_count


@transaction.atomic
def deactivate_notification(notification_id: int) -> None:
    notification = get_notification(notification_id)

    # Guard clauses
    validate_manual_notification(notification.source)

    if not notification.is_active:
        return

    # Happy path
    notification.is_active = False
    notification.save(update_fields=['is_active', 'datetime_modified'])
