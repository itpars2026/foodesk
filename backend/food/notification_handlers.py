"""Backward-compatible holiday notification handlers."""

from food.notifications.holidays import (
    HOLIDAY_NOTIFICATION_LOCK_NAMESPACE as HOLIDAY_NOTIFICATION_LOCK_NAMESPACE,
    notify_holiday_changed as notify_holiday_changed,
    notify_holiday_deleted as notify_holiday_deleted,
    sync_holiday_notifications as sync_holiday_notifications,
)
