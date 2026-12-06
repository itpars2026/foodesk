from django.core.exceptions import ValidationError


def validate_national_id(value: str) -> str:
    national_id = str(value).strip()

    if len(national_id) != 10 or not national_id.isascii() or not national_id.isdecimal():
        raise ValidationError({'national_id': 'National ID must contain exactly 10 digits.'})

    return national_id


def normalize_personnel_number(value: str) -> str:
    normalized = value.strip()
    if not normalized:
        raise ValidationError({'personnel_number': 'Personnel number is required.'})
    return normalized
