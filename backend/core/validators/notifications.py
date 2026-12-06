from django.core.exceptions import ValidationError
from django.utils import timezone

from datetime import datetime


def validate_manual_notification(source: str) -> None:
    if source == 'manual':
        return

    raise ValidationError('اعلان سیستمی از این بخش قابل انتشار نیست.')


def validate_notification_expiration(expires_at: datetime | None) -> None:
    if expires_at is None:
        return

    if expires_at > timezone.now():
        return

    raise ValidationError('تاریخ انقضای اعلان گذشته است.')


def validate_notification_target_roles(send_to_all: bool, has_target_roles: bool) -> None:
    if send_to_all:
        return

    if has_target_roles:
        return

    raise ValidationError('حداقل یک نقش دریافت‌کننده انتخاب کنید.')


def validate_notification_recipients(has_recipients: bool) -> None:
    if has_recipients:
        return

    raise ValidationError('هیچ کاربر فعالی برای دریافت اعلان یافت نشد.')


def validate_system_notification_payload(
    *,
    event_key: str,
    title: str,
    message: str,
    send_to_all: bool,
    group_names: tuple[str, ...],
) -> None:

    if not isinstance(event_key, str) or not event_key.strip():
        raise ValidationError('کلید رویداد الزامی است.')

    if len(event_key) > 150:
        raise ValidationError('کلید رویداد بیش از حد طولانی است.')

    if not isinstance(title, str) or not title.strip():
        raise ValidationError('عنوان اعلان الزامی است.')

    if len(title) > 200:
        raise ValidationError('عنوان اعلان بیش از حد طولانی است.')

    if not isinstance(message, str) or not message.strip():
        raise ValidationError('متن اعلان الزامی است.')

    if send_to_all:
        return

    if group_names:
        return

    raise ValidationError('برای اعلان غیرعمومی باید حداقل یک نقش انتخاب شود.')
