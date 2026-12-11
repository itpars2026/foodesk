"""Shared helpers for the configured application time zone."""

from django.utils import timezone

from datetime import datetime


def local_datetime(value: datetime) -> datetime:
    return timezone.localtime(value, timezone.get_default_timezone())


def local_now() -> datetime:
    return local_datetime(timezone.now())
