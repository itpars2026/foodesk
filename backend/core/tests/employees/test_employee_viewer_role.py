from django.contrib.admin.models import LogEntry
from django.contrib.auth.models import Group, Permission
from django.test import Client, TestCase
from django.urls import reverse

from unittest.mock import patch

from core.models import CustomUser
from core.roles import EMPLOYEE_ROLE, HR_FOOD_ROLE, VIEWER_ROLE
from core.tests.employees.test_employee_api import create_hr_food_user


class EmployeeViewerRoleTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.manager = create_hr_food_user()

        cls.employee = CustomUser.objects.create_user(
            username='9876531',
            password='Maple-Lantern!48Ocean',
            must_change_password=False,
        )

        cls.employee_group = Group.objects.get(
            name=EMPLOYEE_ROLE,
        )

        cls.viewer_group = Group.objects.get(
            name=VIEWER_ROLE,
        )

        cls.employee.groups.add(cls.employee_group)

    def setUp(self):
        self.client.force_login(self.manager)

    def role_url(self, user=None):
        return reverse(
            'employee-viewer-role',
            kwargs={'pk': (user or self.employee).pk},
        )

    def update_role(self, enabled, user=None, client=None):
        return (client or self.client).patch(
            self.role_url(user),
            {'enabled': enabled},
            content_type='application/json',
        )

    def roles(self, user=None):
        return set(
            (user or self.employee).groups.values_list(
                'name',
                flat=True,
            ),
        )

    def test_hr_can_grant_viewer_to_employee(self):
        response = self.update_role(True)

        self.assertEqual(
            response.status_code,
            200,
            response.content,
        )

        self.assertEqual(
            self.roles(),
            {EMPLOYEE_ROLE, VIEWER_ROLE},
        )

        self.assertEqual(
            response.json(),
            {
                'id': self.employee.pk,
                'roles': [EMPLOYEE_ROLE, VIEWER_ROLE],
            },
        )

    def test_hr_can_remove_viewer_without_removing_employee(self):
        self.employee.groups.add(self.viewer_group)

        response = self.update_role(False)

        self.assertEqual(response.status_code, 200)
        self.assertEqual(self.roles(), {EMPLOYEE_ROLE})

    def test_repeated_grant_is_idempotent(self):
        self.employee.groups.add(self.viewer_group)

        before = LogEntry.objects.count()

        response = self.update_role(True)

        self.assertEqual(response.status_code, 200)

        self.assertEqual(
            self.roles(),
            {EMPLOYEE_ROLE, VIEWER_ROLE},
        )

        self.assertEqual(
            LogEntry.objects.count(),
            before,
        )

    def test_repeated_removal_is_idempotent(self):
        before = LogEntry.objects.count()

        response = self.update_role(False)

        self.assertEqual(response.status_code, 200)
        self.assertEqual(self.roles(), {EMPLOYEE_ROLE})
        self.assertEqual(LogEntry.objects.count(), before)

    def test_superuser_can_manage_regular_employee(self):
        admin = CustomUser.objects.create_user(
            username='9876532',
            is_superuser=True,
            is_staff=True,
        )

        self.client.force_login(admin)

        response = self.update_role(True)

        self.assertEqual(response.status_code, 200)
        self.assertIn(VIEWER_ROLE, self.roles())

    def test_employee_cannot_grant_viewer(self):
        self.client.force_login(self.employee)

        response = self.update_role(True)

        self.assertEqual(response.status_code, 403)
        self.assertEqual(self.roles(), {EMPLOYEE_ROLE})

    def test_viewer_only_cannot_manage_roles(self):
        viewer = CustomUser.objects.create_user(
            username='9876533',
        )

        viewer.groups.add(self.viewer_group)

        self.client.force_login(viewer)

        response = self.update_role(True)

        self.assertEqual(response.status_code, 403)

    def test_custom_change_permission_cannot_manage_viewer(self):
        operator = CustomUser.objects.create_user(
            username='9876534',
        )

        operator.user_permissions.add(
            Permission.objects.get(
                content_type__app_label='core',
                codename='change_customuser',
            ),
        )

        self.client.force_login(operator)

        response = self.update_role(True)

        self.assertEqual(response.status_code, 403)

    def test_hr_without_change_permission_cannot_manage_viewer(self):
        permission = Permission.objects.get(
            content_type__app_label='core',
            codename='change_customuser',
        )

        Group.objects.get(
            name=HR_FOOD_ROLE,
        ).permissions.remove(permission)

        self.manager.user_permissions.remove(permission)

        response = self.update_role(True)

        self.assertEqual(response.status_code, 403)

    def test_hr_cannot_manage_own_roles(self):
        response = self.update_role(
            True,
            user=self.manager,
        )

        self.assertEqual(response.status_code, 403)

    def test_hr_cannot_manage_another_hr(self):
        target = CustomUser.objects.create_user(
            username='9876535',
        )

        target.groups.add(
            self.employee_group,
            Group.objects.get(name=HR_FOOD_ROLE),
        )

        response = self.update_role(True, user=target)

        self.assertEqual(response.status_code, 403)

    def test_hr_cannot_manage_superuser(self):
        target = CustomUser.objects.create_user(
            username='9876536',
            is_staff=True,
            is_superuser=True,
        )

        target.groups.add(self.employee_group)

        response = self.update_role(True, user=target)

        self.assertEqual(response.status_code, 403)

    def test_hr_cannot_manage_staff(self):
        self.employee.is_staff = True

        self.employee.save(
            update_fields=['is_staff'],
        )

        response = self.update_role(True)

        self.assertEqual(response.status_code, 403)

    def test_hr_cannot_manage_custom_group_member(self):
        custom = Group.objects.create(
            name='ProtectedViewerOperator',
        )

        self.employee.groups.add(custom)

        response = self.update_role(True)

        self.assertEqual(response.status_code, 403)

    def test_hr_cannot_manage_direct_permission_user(self):
        self.employee.user_permissions.add(
            Permission.objects.get(
                content_type__app_label='core',
                codename='view_customuser',
            ),
        )

        response = self.update_role(True)

        self.assertEqual(response.status_code, 403)

    def test_viewer_only_target_cannot_lose_viewer(self):
        target = CustomUser.objects.create_user(
            username='9876537',
        )

        target.groups.add(self.viewer_group)

        response = self.update_role(
            False,
            user=target,
        )

        self.assertEqual(response.status_code, 400)
        self.assertEqual(self.roles(target), {VIEWER_ROLE})

    def test_target_without_employee_cannot_gain_viewer(self):
        target = CustomUser.objects.create_user(
            username='9876538',
        )

        response = self.update_role(
            True,
            user=target,
        )

        self.assertEqual(response.status_code, 400)
        self.assertEqual(self.roles(target), set())

    def test_invalid_boolean_is_rejected(self):
        for value in ('true', 'false', 1, 0, None, 'hrFood'):
            with self.subTest(value=value):
                response = self.update_role(value)
                self.assertEqual(response.status_code, 400)

        self.assertEqual(self.roles(), {EMPLOYEE_ROLE})

    def test_missing_enabled_is_rejected(self):
        response = self.client.patch(
            self.role_url(),
            {},
            content_type='application/json',
        )

        self.assertEqual(response.status_code, 400)

    def test_arbitrary_role_fields_are_rejected(self):
        response = self.client.patch(
            self.role_url(),
            {
                'enabled': True,
                'roles': ['hrFood'],
                'is_superuser': True,
            },
            content_type='application/json',
        )

        self.assertEqual(response.status_code, 400)
        self.assertEqual(self.roles(), {EMPLOYEE_ROLE})

    def test_role_update_preserves_account_fields(self):
        before = CustomUser.objects.get(
            pk=self.employee.pk,
        )

        response = self.update_role(True)

        self.assertEqual(response.status_code, 200)

        after = CustomUser.objects.get(
            pk=self.employee.pk,
        )

        for field in (
            'password',
            'auth_version',
            'is_active',
            'is_staff',
            'is_superuser',
            'must_change_password',
            'username',
        ):
            self.assertEqual(
                getattr(before, field),
                getattr(after, field),
            )

    def test_grant_does_not_activate_inactive_employee(self):
        CustomUser.objects.filter(
            pk=self.employee.pk,
        ).update(is_active=False)

        response = self.update_role(True)

        self.assertEqual(response.status_code, 200)

        self.employee.refresh_from_db()

        self.assertFalse(self.employee.is_active)
        self.assertIn(VIEWER_ROLE, self.roles())

    def test_role_grant_creates_audit_log(self):
        response = self.update_role(True)

        self.assertEqual(response.status_code, 200)

        self.assertTrue(
            LogEntry.objects.filter(
                user=self.manager,
                object_id=str(self.employee.pk),
                change_message=('Employee management: Viewer role granted.'),
            ).exists(),
        )

    def test_role_removal_creates_audit_log(self):
        self.employee.groups.add(self.viewer_group)

        response = self.update_role(False)

        self.assertEqual(response.status_code, 200)

        self.assertTrue(
            LogEntry.objects.filter(
                user=self.manager,
                object_id=str(self.employee.pk),
                change_message=('Employee management: Viewer role removed.'),
            ).exists(),
        )

    def test_audit_failure_rolls_back_role_grant(self):
        with (
            patch(
                'core.views.employees.LogEntry.objects.create',
                side_effect=RuntimeError('Forced audit failure'),
            ),
            self.assertRaises(RuntimeError),
        ):
            self.update_role(True)

        self.assertEqual(self.roles(), {EMPLOYEE_ROLE})

    def test_audit_failure_rolls_back_role_removal(self):
        self.employee.groups.add(self.viewer_group)

        with (
            patch(
                'core.views.employees.LogEntry.objects.create',
                side_effect=RuntimeError('Forced audit failure'),
            ),
            self.assertRaises(RuntimeError),
        ):
            self.update_role(False)

        self.assertEqual(
            self.roles(),
            {EMPLOYEE_ROLE, VIEWER_ROLE},
        )

    def test_existing_session_receives_updated_permissions(self):
        employee_client = Client()

        employee_client.force_login(self.employee)

        before = employee_client.get(
            reverse('auth-session'),
        ).json()

        self.assertNotIn(VIEWER_ROLE, before['roles'])

        response = self.update_role(True)

        self.assertEqual(response.status_code, 200)

        after = employee_client.get(
            reverse('auth-session'),
        ).json()

        self.assertIn(VIEWER_ROLE, after['roles'])

        self.assertIn(
            'food.view_management_reports',
            after['permissions'],
        )

    def test_existing_session_loses_viewer_permissions(self):
        self.employee.groups.add(self.viewer_group)

        employee_client = Client()

        employee_client.force_login(self.employee)

        before = employee_client.get(
            reverse('auth-session'),
        ).json()

        self.assertIn(
            'food.view_management_reports',
            before['permissions'],
        )

        response = self.update_role(False)

        self.assertEqual(response.status_code, 200)

        after = employee_client.get(
            reverse('auth-session'),
        ).json()

        self.assertNotIn(VIEWER_ROLE, after['roles'])

        self.assertNotIn(
            'food.view_management_reports',
            after['permissions'],
        )

    def test_anonymous_cannot_manage_roles(self):
        self.client.logout()

        response = self.update_role(True)

        self.assertEqual(response.status_code, 403)

    def test_role_update_requires_csrf(self):
        client = Client(enforce_csrf_checks=True)

        client.force_login(self.manager)

        response = self.update_role(
            True,
            client=client,
        )

        self.assertEqual(response.status_code, 403)
        self.assertEqual(self.roles(), {EMPLOYEE_ROLE})

        csrf = client.get(
            reverse('auth-csrf'),
        ).json()['csrf_token']

        response = client.patch(
            self.role_url(),
            {'enabled': True},
            content_type='application/json',
            HTTP_X_CSRFTOKEN=csrf,
        )

        self.assertEqual(response.status_code, 200)
        self.assertIn(VIEWER_ROLE, self.roles())

    def test_non_object_json_payloads_are_rejected(self):
        for payload in (
            '[]',
            '[true]',
            '"invalid"',
            '42',
            'true',
            'false',
            'null',
        ):
            with self.subTest(payload=payload):
                response = self.client.patch(
                    self.role_url(),
                    payload,
                    content_type='application/json',
                )

                self.assertEqual(
                    response.status_code,
                    400,
                    response.content,
                )

        self.assertEqual(self.roles(), {EMPLOYEE_ROLE})

    def test_form_payload_cannot_change_viewer_role(self):
        response = self.client.patch(
            self.role_url(),
            'enabled=true',
            content_type='application/x-www-form-urlencoded',
        )

        self.assertEqual(response.status_code, 400)
        self.assertEqual(self.roles(), {EMPLOYEE_ROLE})
