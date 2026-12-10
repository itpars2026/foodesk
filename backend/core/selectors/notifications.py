from core.models import NotificationRecipient


def visible_notifications(user, *, now):
    return (
        NotificationRecipient.objects.for_user(user)
        .visible_at(now)
        .select_related('notification')
        .order_by(
            '-notification__starts_at',
            '-notification_id',
        )
    )
