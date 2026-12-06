from core.models import Notification, NotificationRecipient


def create_recipients(notification: Notification, users) -> None:
    NotificationRecipient.objects.bulk_create(
        (
            NotificationRecipient(
                notification=notification,
                user_id=user_id,
            )
            for user_id in users.values_list('pk', flat=True)
        ),
        ignore_conflicts=True,
        batch_size=500,
    )


def create_initial_recipients(
    notification: Notification,
    users,
) -> int:
    recipients = [
        NotificationRecipient(
            notification=notification,
            user_id=user_id,
        )
        for user_id in users.values_list('pk', flat=True).iterator(chunk_size=500)
    ]

    NotificationRecipient.objects.bulk_create(
        recipients,
        batch_size=500,
    )

    return len(recipients)
