"""Shared text normalization utilities."""

_DIGITS = str.maketrans(
    '۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩',
    '01234567890123456789',
)


def normalize_digits(value: str) -> str:
    return value.translate(_DIGITS)
