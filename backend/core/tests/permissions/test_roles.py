from django.contrib.auth.models import Group
from django.test import TestCase

from core.roles import (
    EMPLOYEE_ROLE,
    HR_FOOD_CORE_PERMISSIONS,
    HR_FOOD_FOOD_PERMISSIONS,
    HR_FOOD_ROLE,
    VIEWER_FOOD_PERMISSIONS,
    VIEWER_ROLE,
)


class RolesTests(TestCase):
    def test_required_groups_are_provisioned(self):
        assert set(
            Group.objects.filter(name__in=(HR_FOOD_ROLE, EMPLOYEE_ROLE, VIEWER_ROLE)).values_list('name', flat=True)
        ) == {HR_FOOD_ROLE, EMPLOYEE_ROLE, VIEWER_ROLE}

    def test_hr_food_receives_only_current_core_management_permissions(self):
        hr_food = Group.objects.get(name=HR_FOOD_ROLE)
        permission_codes = set(
            hr_food.permissions.filter(content_type__app_label='core').values_list('codename', flat=True)
        )

        assert permission_codes == set(HR_FOOD_CORE_PERMISSIONS)

    def test_hr_food_receives_food_management_permissions(self):
        hr_food = Group.objects.get(name=HR_FOOD_ROLE)
        permission_codes = set(
            hr_food.permissions.filter(content_type__app_label='food').values_list('codename', flat=True)
        )

        assert permission_codes == set(HR_FOOD_FOOD_PERMISSIONS)

    def test_viewer_receives_read_only_food_permissions(self):
        viewer = Group.objects.get(name=VIEWER_ROLE)
        permission_codes = set(
            viewer.permissions.filter(content_type__app_label='food').values_list('codename', flat=True)
        )

        assert permission_codes == set(VIEWER_FOOD_PERMISSIONS)

    def test_existing_hr_food_receives_monthly_pricing_permissions(self):
        from django.apps import apps
        from django.db import connection

        from importlib import import_module

        migration = import_module('core.migrations.0018_grant_hrfood_monthly_pricing')

        group = Group.objects.get(name=HR_FOOD_ROLE)

        required = {
            'view_monthly_pricing',
            'manage_monthly_pricing',
            'lock_monthly_pricing',
        }

        permissions = list(
            group.permissions.filter(
                content_type__app_label='food',
                codename__in=required,
            )
        )

        self.assertEqual(len(permissions), 3)

        group.permissions.remove(*permissions)

        before = set(group.permissions.values_list('pk', flat=True))

        viewer = Group.objects.get(name=VIEWER_ROLE)
        viewer_before = set(viewer.permissions.values_list('pk', flat=True))

        with connection.schema_editor(atomic=False) as editor:
            migration.grant_monthly_pricing_permissions(apps, editor)
            migration.grant_monthly_pricing_permissions(apps, editor)

        after = set(group.permissions.values_list('pk', flat=True))

        self.assertEqual(
            after,
            before | {permission.pk for permission in permissions},
        )

        self.assertEqual(
            set(viewer.permissions.values_list('pk', flat=True)),
            viewer_before,
        )
