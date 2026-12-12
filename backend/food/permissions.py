"""Permissions for the food application."""

from rest_framework.permissions import BasePermission

from typing import ClassVar

from core.roles import EMPLOYEE_ROLE, HR_FOOD_ROLE, VIEWER_ROLE


class IsCatalogReaderOrManager(BasePermission):
    message = 'You do not have permission to perform this catalog operation.'

    def has_permission(self, request, view) -> bool:
        user = request.user

        if not user or not user.is_authenticated or not user.is_active:
            return False

        if user.is_superuser:
            return True

        queryset = getattr(view, 'queryset', None)
        model = getattr(queryset, 'model', None)

        if model is None:
            return False

        app_label = model._meta.app_label
        model_name = model._meta.model_name

        method_permissions = {
            'GET': 'view',
            'HEAD': 'view',
            'OPTIONS': 'view',
            'POST': 'add',
            'PUT': 'change',
            'PATCH': 'change',
        }

        operation = method_permissions.get(request.method)

        if operation is None:
            return False

        permission = f'{app_label}.{operation}_{model_name}'

        if user.has_perm(permission):
            return True

        # Preserve existing employee/viewer catalog read access.
        return (
            request.method in ('GET', 'HEAD', 'OPTIONS')
            and user.groups.filter(name__in=(EMPLOYEE_ROLE, VIEWER_ROLE)).exists()
        )


class IsMonthlyPricingAuthorized(BasePermission):
    message = 'You do not have permission to perform this monthly pricing operation.'

    ACTION_PERMISSIONS: ClassVar[dict[str, str]] = {
        'list': 'food.view_monthly_pricing',
        'retrieve': 'food.view_monthly_pricing',
        'audit': 'food.view_monthly_pricing',
        'metadata': 'food.view_monthly_pricing',
        'template': 'food.manage_monthly_pricing',
        'import_preview': 'food.manage_monthly_pricing',
        'import_workbook': 'food.manage_monthly_pricing',
        'create': 'food.manage_monthly_pricing',
        'prices': 'food.manage_monthly_pricing',
        'copy_catalog': 'food.manage_monthly_pricing',
        'copy_previous': 'food.manage_monthly_pricing',
        'lock': 'food.lock_monthly_pricing',
    }

    def has_permission(self, request, view) -> bool:
        user = request.user

        if not user or not user.is_authenticated or not user.is_active:
            return False

        if user.must_change_password:
            return False

        action = getattr(view, 'action', None)

        # Let DRF return 405 for unsupported methods requested
        # by an authenticated and authorized super administrator.
        if action is None:
            return bool(user.is_superuser)

        if action == 'unlock':
            return bool(user.is_superuser)

        required = self.ACTION_PERMISSIONS.get(action)

        if required is None:
            return False

        return bool(user.is_superuser or user.has_perm(required))


class IsMenuCategoryAuthorized(BasePermission):
    message = 'You do not have permission to manage menu categories.'

    MANAGEMENT_PERMISSIONS: ClassVar[tuple[str, ...]] = (
        'food.view_menucategory',
        'food.add_menucategory',
        'food.change_menucategory',
    )

    def has_permission(self, request, view) -> bool:
        user = request.user

        if not user or not user.is_authenticated or not user.is_active or user.must_change_password:
            return False

        if user.is_superuser:
            return True

        if request.method == 'POST':
            return user.has_perm('food.add_menucategory')

        if request.method == 'PATCH':
            return user.has_perm('food.change_menucategory')

        if request.method in ('GET', 'HEAD', 'OPTIONS'):
            if request.query_params.get('include_inactive') == 'true':
                return any(user.has_perm(permission) for permission in self.MANAGEMENT_PERMISSIONS)

            return True

        return False


class CanModifyOwnReservations(BasePermission):
    message = 'You do not have permission to modify reservations.'

    @staticmethod
    def can_modify(user) -> bool:
        if not user or not user.is_authenticated or not user.is_active:
            return False

        if user.is_superuser:
            return True

        if user.must_change_password:
            return False

        roles = set(
            user.groups.filter(
                name__in=(EMPLOYEE_ROLE, HR_FOOD_ROLE, VIEWER_ROLE),
            ).values_list('name', flat=True),
        )

        return VIEWER_ROLE not in roles or EMPLOYEE_ROLE in roles or HR_FOOD_ROLE in roles

    def has_permission(self, request, view) -> bool:
        user = request.user

        if not user or not user.is_authenticated or not user.is_active:
            return False

        if request.method in ('GET', 'HEAD', 'OPTIONS'):
            return True

        return self.can_modify(user)
