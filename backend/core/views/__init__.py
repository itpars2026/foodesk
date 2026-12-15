"""Core API viewsets."""

from core.models import SiteSettings as SiteSettings
from core.views.auth import AuthViewSet as AuthViewSet
from core.views.config import ConfigViewSet as ConfigViewSet
from core.views.employee_imports import EmployeeImportViewSet as EmployeeImportViewSet
from core.views.employees import EmployeeViewSet as EmployeeViewSet
from core.views.groups import GroupViewSet as GroupViewSet
from core.views.health import HealthViewSet as HealthViewSet
from core.views.notifications import NotificationViewSet as NotificationViewSet
from core.views.permissions import PermissionViewSet as PermissionViewSet
