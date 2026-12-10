from django.contrib import admin
from django.contrib.auth.models import AnonymousUser, Group, Permission
from django.test import TestCase
from django.utils import timezone

from datetime import timedelta
from importlib import import_module
from types import SimpleNamespace

from core import services, validators, views
from core.admin import (
    BuildingAdmin,
    CustomUserAdmin,
    DepartmentAdmin,
    NotificationAdmin,
    NotificationRecipientAdmin,
    ProfileAdmin,
    SiteSettingsAdmin,
)
from core.models import (
    Building,
    CustomUser,
    Department,
    Notification,
    NotificationRecipient,
    Profile,
    SiteSettings,
)
from core.roles import ASSIGNABLE_PERMISSIONS, EMPLOYEE_ROLE, VIEWER_ROLE
from core.selectors.groups import group_members
from core.selectors.notifications import visible_notifications
from core.selectors.permissions import assignable_permissions
from core.selectors.profiles import profile_options
from food.permissions import IsCatalogReaderOrManager


class CoreCompatibilityTests(TestCase):
    def test_viewset_imports(self):
        modules = {
            'auth': 'AuthViewSet',
            'config': 'ConfigViewSet',
            'employees': 'EmployeeViewSet',
            'groups': 'GroupViewSet',
            'health': 'HealthViewSet',
            'notifications': 'NotificationViewSet',
            'permissions': 'PermissionViewSet',
        }

        for module, name in modules.items():
            with self.subTest(name=name):
                canonical = import_module(f'core.views.{module}')
                self.assertIs(
                    getattr(views, name),
                    getattr(canonical, name),
                )

    def test_service_sentinel_identity(self):
        common = import_module('core.services.common')
        employees = import_module('core.services.employees')
        profiles = import_module('core.services.profiles')

        self.assertIs(services.UNSET, common.UNSET)
        self.assertIs(employees.UNSET, common.UNSET)
        self.assertIs(profiles.UNSET, common.UNSET)

    def test_service_imports(self):
        employees = import_module('core.services.employees')
        profiles = import_module('core.services.profiles')

        self.assertIs(services.create_employee, employees.create_employee)
        self.assertIs(services.update_employee, employees.update_employee)
        self.assertIs(
            services.update_profile_preferences,
            profiles.update_profile_preferences,
        )

    def test_subsidy_imports(self):
        legacy = import_module('core.subsidy')
        canonical = import_module('core.services.subsidies')

        names = (
            'jalali_month_bounds',
            'subsidy_deadline',
            'current_and_next_jalali_month',
            'can_change_subsidy',
            'effective_subsidy',
            'set_monthly_subsidy',
        )

        for name in names:
            with self.subTest(name=name):
                self.assertIs(
                    getattr(legacy, name),
                    getattr(canonical, name),
                )

    def test_branding_validator_migration_compatibility(self):
        canonical = import_module('core.validators.branding')
        migration = import_module('core.migrations.0007_site_settings')

        self.assertIs(
            validators.validate_brand_image,
            canonical.validate_brand_image,
        )
        self.assertIs(
            migration.core.validators.validate_brand_image,
            canonical.validate_brand_image,
        )

        for field in ('logo', 'favicon'):
            self.assertIn(
                canonical.validate_brand_image,
                SiteSettings._meta.get_field(field).validators,
            )

    def test_admin_registrations(self):
        expected = {
            CustomUser: CustomUserAdmin,
            Profile: ProfileAdmin,
            Building: BuildingAdmin,
            Department: DepartmentAdmin,
            SiteSettings: SiteSettingsAdmin,
            Notification: NotificationAdmin,
            NotificationRecipient: NotificationRecipientAdmin,
        }

        for model, admin_class in expected.items():
            with self.subTest(model=model.__name__):
                self.assertTrue(admin.site.is_registered(model))
                self.assertIs(
                    type(admin.site._registry[model]),
                    admin_class,
                )


class CoreSelectorTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.user = CustomUser.objects.create_user(username='selector_user')
        cls.other = CustomUser.objects.create_user(username='selector_other')

    def test_profile_options_only_include_active_records(self):
        Building.objects.create(number='22001')
        Building.objects.create(number='11001')
        Building.objects.create(number='33001', is_active=False)

        Department.objects.create(number='222')
        Department.objects.create(number='111')
        Department.objects.create(number='333', is_active=False)

        buildings, departments = profile_options()

        self.assertEqual(
            [row['number'] for row in buildings],
            ['11001', '22001'],
        )
        self.assertEqual(
            [row['number'] for row in departments],
            ['111', '222'],
        )

    def test_group_members_preserve_fields_and_order(self):
        group = Group.objects.create(name='Selector test group')
        group.user_set.add(self.user, self.other)

        rows = list(group_members(group))

        self.assertEqual(
            [row['username'] for row in rows],
            ['selector_other', 'selector_user'],
        )
        self.assertEqual(
            set(rows[0]),
            {'id', 'username', 'first_name', 'last_name', 'is_active'},
        )

    def test_assignable_permissions_respect_allowlist(self):
        permissions = list(assignable_permissions())

        actual = {(permission.content_type.app_label, permission.codename) for permission in permissions}

        expected = {
            (app_label, codename) for app_label, codenames in ASSIGNABLE_PERMISSIONS.items() for codename in codenames
        }

        self.assertEqual(actual, expected)

    def test_notification_visibility_boundaries(self):
        now = timezone.now()

        def create_notification(**overrides):
            payload = {
                'title': 'Selector test',
                'message': 'Test message',
                'is_active': True,
                'starts_at': now - timedelta(hours=1),
            }
            payload.update(overrides)
            notification = Notification.objects.create(**payload)
            NotificationRecipient.objects.create(
                notification=notification,
                user=self.user,
            )
            return notification

        visible = create_notification()
        boundary = create_notification(starts_at=now)

        create_notification(is_active=False)
        create_notification(starts_at=now + timedelta(seconds=1))
        create_notification(expires_at=now)
        create_notification(expires_at=now - timedelta(seconds=1))

        other_notification = Notification.objects.create(
            title='Other user',
            message='Not visible',
            is_active=True,
            starts_at=now,
        )
        NotificationRecipient.objects.create(
            notification=other_notification,
            user=self.other,
        )

        actual = list(visible_notifications(self.user, now=now).values_list('notification_id', flat=True))

        self.assertEqual(actual, [boundary.pk, visible.pk])


class CatalogPermissionRegressionTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.employee = CustomUser.objects.create_user(username='catalog_employee')
        cls.viewer = CustomUser.objects.create_user(username='catalog_viewer')
        cls.custom = CustomUser.objects.create_user(username='catalog_custom')

        cls.employee.groups.add(Group.objects.get(name=EMPLOYEE_ROLE))
        cls.viewer.groups.add(Group.objects.get(name=VIEWER_ROLE))

    def allowed(self, user, method):
        from food.models import Food

        request = SimpleNamespace(user=user, method=method)
        view = SimpleNamespace(queryset=Food.objects.none())

        return IsCatalogReaderOrManager().has_permission(request, view)

    def test_catalog_role_fallback_is_read_only(self):
        for user in (self.employee, self.viewer):
            for method in ('GET', 'HEAD', 'OPTIONS'):
                with self.subTest(user=user.username, method=method):
                    self.assertTrue(self.allowed(user, method))

            for method in ('POST', 'PUT', 'PATCH', 'DELETE'):
                with self.subTest(user=user.username, method=method):
                    self.assertFalse(self.allowed(user, method))

    def test_catalog_explicit_permissions_and_denials(self):
        self.assertFalse(self.allowed(AnonymousUser(), 'GET'))
        self.assertFalse(self.allowed(self.custom, 'GET'))

        permission = Permission.objects.get(
            content_type__app_label='food',
            codename='add_food',
        )
        self.custom.user_permissions.add(permission)

        user = CustomUser.objects.get(pk=self.custom.pk)

        self.assertTrue(self.allowed(user, 'POST'))
        self.assertFalse(self.allowed(user, 'PATCH'))
        self.assertFalse(self.allowed(user, 'DELETE'))

        user.is_active = False
        self.assertFalse(self.allowed(user, 'POST'))
