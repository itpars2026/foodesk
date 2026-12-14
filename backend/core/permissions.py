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
        'buildings': 'core.add_customuser',
        'departments': 'core.add_customuser',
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
            return self.can_manage_employee_action(user, getattr(view, 'action', None))

        # Preserve existing behavior for other endpoints using this
        # permission class, including subsidy preferences.
        return user.groups.filter(name=HR_FOOD_ROLE).exists()

    @classmethod
    def can_manage_employee_action(cls, user, action, *, is_hr_food=None) -> bool:
        if not user or not user.is_authenticated or not user.is_active:
            return False

        if user.is_superuser:
            return True

        required = cls.EMPLOYEE_ACTION_PERMISSIONS.get(action)

        if action in ('reset_password', 'viewer_role', 'buildings', 'departments'):
            if is_hr_food is None:
                is_hr_food = user.groups.filter(name=HR_FOOD_ROLE).exists()

            if not is_hr_food:
                return False

        return bool(required and user.has_perm(required))

    def has_object_permission(self, request, view, obj) -> bool:
        if getattr(view, 'basename', None) != 'employee':
            return True

        if request.method in ('GET', 'HEAD', 'OPTIONS'):
            return True

        return self.can_modify_employee_target(request.user, obj)

    @staticmethod
    def can_manage_employee_groups(user, obj, *, has_direct_permissions=None) -> bool:
        if not (user and user.is_authenticated and user.is_active and user.is_superuser):
            return False
        if user.pk == obj.pk or obj.is_superuser:
            return False
        if has_direct_permissions is None:
            has_direct_permissions = obj.user_permissions.exists()
        return not has_direct_permissions

    @staticmethod
    def can_modify_employee_target(user, obj, *, roles=None, has_direct_permissions=None) -> bool:
        if user.is_superuser:
            return True

        if obj.pk == user.pk or obj.is_superuser or obj.is_staff:
            return False

        if has_direct_permissions is None:
            has_direct_permissions = obj.user_permissions.exists()

        if has_direct_permissions:
            return False

        if roles is None:
            return not obj.groups.exclude(name__in=(EMPLOYEE_ROLE, VIEWER_ROLE)).exists()

        return not (set(roles) - {EMPLOYEE_ROLE, VIEWER_ROLE})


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
