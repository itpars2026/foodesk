"""Core Django admin registrations."""

from core.admin.notifications import (
    NotificationAdmin as NotificationAdmin,
    NotificationRecipientAdmin as NotificationRecipientAdmin,
    NotificationRoleInline as NotificationRoleInline,
)
from core.admin.organization import (
    BuildingAdmin as BuildingAdmin,
    DepartmentAdmin as DepartmentAdmin,
)
from core.admin.settings import (
    SiteSettingsAdmin as SiteSettingsAdmin,
)
from core.admin.users import (
    CustomUserAdmin as CustomUserAdmin,
    ProfileAdmin as ProfileAdmin,
)
