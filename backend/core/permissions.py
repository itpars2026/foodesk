from rest_framework.permissions import BasePermission

from typing import ClassVar

from core.roles import EMPLOYEE_ROLE, HR_FOOD_ROLE, VIEWER_ROLE


class HasChangedInitialPassword(BasePermission):
    message = 'You must change your initial password before continuing.'

    def has_permission(self, request, view) -> bool:
        user = request.user
        return bool(user and user.is_authenticated and (user.is_superuser or not user.must_change_password))


class IsHRFoodOrSuperAdmin(BasePermission):
    message = 'You do not have permission to manage employees.'

    EMPLOYEE_ACTION_PERMISSIONS: ClassVar[dict[str, str]] = {
        'list': 'core.view_customuser',
        'search': 'core.view_customuser',
        'retrieve': 'core.view_customuser',
        'create': 'core.add_customuser',
        'partial_update': 'core.change_customuser',
        'reset_password': 'core.change_customuser',
        'viewer_role': 'core.change_customuser',
        'update': 'core.change_customuser',
    }

    def has_permission(self, request, view) -> bool:
        user = request.user

        if not user or not user.is_authenticated or not user.is_active:
            return False

        if user.is_superuser:
            return True

        # Employee API: authorize each action by its Django permission.
        if getattr(view, 'basename', None) == 'employee':
            required = self.EMPLOYEE_ACTION_PERMISSIONS.get(getattr(view, 'action', None))

            if (
                getattr(view, 'action', None) in ('reset_password', 'viewer_role')
                and not user.groups.filter(name=HR_FOOD_ROLE).exists()
            ):
                return False

            return bool(required and user.has_perm(required))

        # Preserve existing behavior for other endpoints using this
        # permission class, including subsidy preferences.
        return user.groups.filter(name=HR_FOOD_ROLE).exists()

    def has_object_permission(self, request, view, obj) -> bool:
        if getattr(view, 'basename', None) != 'employee':
            return True

        if request.method in ('GET', 'HEAD', 'OPTIONS'):
            return True

        user = request.user

        if user.is_superuser:
            return True

        if obj.pk == user.pk or obj.is_superuser or obj.is_staff:
            return False

        if obj.user_permissions.exists():
            return False

        return not obj.groups.exclude(name__in=(EMPLOYEE_ROLE, VIEWER_ROLE)).exists()


class IsHRFoodViewerOrSuperAdmin(BasePermission):
    message = 'You do not have permission to access this resource.'

    def has_permission(self, request, view) -> bool:
        user = request.user

        if not user or not user.is_authenticated or not user.is_active:
            return False

        if user.is_superuser:
            return True

        # Organizational reports require their own explicit permission.
        if getattr(view, 'basename', None) == 'daily-report':
            if request.method not in ('GET', 'HEAD', 'OPTIONS'):
                return False

            return user.has_perm('food.view_management_reports')

        # Preserve existing behavior for unrelated endpoints.
        if user.groups.filter(name=HR_FOOD_ROLE).exists():
            return True

        return bool(request.method in ('GET', 'HEAD', 'OPTIONS') and user.groups.filter(name=VIEWER_ROLE).exists())


class IsSuperAdmin(BasePermission):
    message = 'Only active super administrators can access API documentation.'

    def has_permission(self, request, view) -> bool:
        user = request.user

        return bool(user and user.is_authenticated and user.is_active and user.is_superuser)
