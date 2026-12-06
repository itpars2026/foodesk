from django.contrib.auth import password_validation
from django.core.exceptions import ValidationError


def validate_new_password(value: str, user) -> str:
    if value == user.username:
        raise ValidationError({'new_password': 'The new password cannot be the personnel number.'})

    try:
        password_validation.validate_password(value, user)
    except ValidationError as exc:
        raise ValidationError({'new_password': list(exc.messages)}) from exc

    return value
