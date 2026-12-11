"""Jalali date conversion for Excel and other presentation boundaries.

API and database dates remain Gregorian ISO dates.
"""

from datetime import date, datetime, timedelta
import re

import jdatetime

from common.datetime import local_datetime, local_now
from common.text import normalize_digits

_JALALI_PATTERN = re.compile(r'[0-9]{4}/[0-9]{2}/[0-9]{2}')


def parse_jalali_date(value: str) -> date:
    text = normalize_digits(value.strip())

    if _JALALI_PATTERN.fullmatch(text) is None:
        raise ValueError('Jalali date must be YYYY/MM/DD')

    year, month, day = map(int, text.split('/'))

    if not (1 <= year <= 9377 and 1 <= month <= 12 and 1 <= day <= 31):
        raise ValueError(f'invalid Jalali date: {value}')

    try:
        converted = jdatetime.date(year, month, day).togregorian()
    except (ValueError, OverflowError) as exc:
        raise ValueError(f'invalid Jalali date: {value}') from exc

    if jdatetime.date.fromgregorian(date=converted) != jdatetime.date(year, month, day):
        raise ValueError(f'invalid Jalali date: {value}')

    return converted


def format_jalali_date(value: date) -> str:
    jalali = jdatetime.date.fromgregorian(date=value)
    return f'{jalali.year:04d}/{jalali.month:02d}/{jalali.day:02d}'


def next_jalali_month(year: int, month: int) -> tuple[int, int]:
    if year < 1 or not 1 <= month <= 12:
        raise ValueError('Invalid Jalali year or month')

    return (year + 1, 1) if month == 12 else (year, month + 1)


def jalali_month_range(year: int, month: int) -> tuple[date, date]:
    """Return Gregorian month boundaries with an exclusive end."""
    next_year, next_month = next_jalali_month(year, month)

    start = jdatetime.date(year, month, 1).togregorian()
    end = jdatetime.date(next_year, next_month, 1).togregorian()

    return start, end


def jalali_month_bounds(year: int, month: int) -> tuple[date, date]:
    """Return Gregorian month boundaries with an inclusive end."""
    start, end = jalali_month_range(year, month)
    return start, end - timedelta(days=1)


def current_and_next_jalali_month(now: datetime | None = None) -> tuple[tuple[int, int], tuple[int, int]]:
    now = local_datetime(now) if now is not None else local_now()
    today = jdatetime.date.fromgregorian(date=now.date())

    current = (today.year, today.month)
    return current, next_jalali_month(*current)


def jalali_month_index(year: int, month: int) -> int:
    return year * 12 + month - 1


def format_jalali_datetime(value: datetime) -> str:
    """Format an aware datetime in the configured local timezone."""
    value = local_datetime(value)
    return f'{format_jalali_date(value.date())} {value:%H:%M:%S}'
