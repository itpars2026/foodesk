from django.db.models import Q

from core.models import NotificationRecipient


def visible_notifications(user, *, now):
    return (
        NotificationRecipient.objects.filter(
            user=user,
            notification__is_active=True,
            notification__starts_at__lte=now,
        )
        .filter(Q(notification__expires_at__isnull=True) | Q(notification__expires_at__gt=now))
        .select_related('notification')
        .order_by(
            '-notification__starts_at',
            '-notification_id',
        )
    )
