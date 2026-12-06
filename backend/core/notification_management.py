"""Backward-compatible notification management imports."""

from core.notifications.management import (
    create_manual_notification as create_manual_notification,
    is_notification_manager as is_notification_manager,
    list_target_roles as list_target_roles,
)
from core.serializers.notifications import (
    ALLOWED_TARGET_ROLES as ALLOWED_TARGET_ROLES,
    ManualNotificationSerializer as ManualNotificationSerializer,
)
