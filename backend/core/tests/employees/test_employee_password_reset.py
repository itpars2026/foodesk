from django.contrib.admin.models import LogEntry
from django.contrib.auth import SESSION_KEY
from django.contrib.auth.models import Group, Permission
from django.test import Client, TestCase
from django.urls import reverse

from unittest.mock import patch

from core.models import CustomUser
from core.roles import EMPLOYEE_ROLE, VIEWER_ROLE
from core.tests.employees.test_employee_api import create_hr_food_user


class EmployeePasswordResetTests(TestCase):
    OLD_PASSWORD = 'Original-Password-2026!'  # noqa: S105
    NEW_PASSWORD = 'Temporary-Strong-2026!'  # noqa: S105

    @classmethod
    def setUpTestData(cls):
        cls.manager = create_hr_food_user()

        cls.employee = CustomUser.objects.create_user(
            username='password-reset-001',
            password=cls.OLD_PASSWORD,
            must_change_password=False,
        )

        cls.employee.groups.add(
            Group.objects.get(name=EMPLOYEE_ROLE),
            Group.objects.get(name=VIEWER_ROLE),
        )

    def setUp(self):
        self.client.force_login(self.manager)

        self.url = reverse(
            'employee-reset-password',
            kwargs={'pk': self.employee.pk},
        )

    def reset(self, **overrides):
        data = {
            'new_password': self.NEW_PASSWORD,
            'confirm_password': self.NEW_PASSWORD,
        }

        data.update(overrides)

        return self.client.post(
            self.url,
            data,
            content_type='application/json',
        )

    def fresh_employee(self):
        return CustomUser.objects.get(pk=self.employee.pk)

    def test_hr_can_reset_password(self):
        response = self.reset()

        self.assertEqual(response.status_code, 204, response.content)
        self.assertEqual(response.content, b'')

        employee = self.fresh_employee()

        self.assertTrue(employee.check_password(self.NEW_PASSWORD))
        self.assertFalse(employee.check_password(self.OLD_PASSWORD))

    def test_reset_requires_password_change(self):
        response = self.reset()
        self.assertEqual(response.status_code, 204)

        self.assertTrue(self.fresh_employee().must_change_password)

    def test_reset_increments_auth_version(self):
        version = self.fresh_employee().auth_version

        response = self.reset()
        self.assertEqual(response.status_code, 204)

        self.assertEqual(
            self.fresh_employee().auth_version,
            version + 1,
        )

    def test_reset_preserves_roles(self):
        before = set(
            self.employee.groups.values_list('name', flat=True),
        )

        response = self.reset()
        self.assertEqual(response.status_code, 204)

        after = set(
            self.fresh_employee().groups.values_list('name', flat=True),
        )

        self.assertEqual(before, after)

    def test_reset_does_not_activate_inactive_employee(self):
        CustomUser.objects.filter(pk=self.employee.pk).update(
            is_active=False,
        )

        response = self.reset()
        self.assertEqual(response.status_code, 204)

        self.assertFalse(self.fresh_employee().is_active)

    def test_old_password_cannot_login(self):
        response = self.reset()
        self.assertEqual(response.status_code, 204)

        client = Client()

        self.assertFalse(
            client.login(
                username=self.employee.username,
                password=self.OLD_PASSWORD,
            ),
        )

    def test_temporary_password_can_login(self):
        response = self.reset()
        self.assertEqual(response.status_code, 204)

        client = Client()

        self.assertTrue(
            client.login(
                username=self.employee.username,
                password=self.NEW_PASSWORD,
            ),
        )

    def test_reset_invalidates_existing_sessions(self):
        first = Client()
        second = Client()

        first.force_login(self.fresh_employee())
        second.force_login(self.fresh_employee())

        self.assertIn(SESSION_KEY, first.session)
        self.assertIn(SESSION_KEY, second.session)

        response = self.reset()
        self.assertEqual(response.status_code, 204)

        for client in (first, second):
            response = client.get('/')

            self.assertFalse(
                response.wsgi_request.user.is_authenticated,
            )

            self.assertNotIn(SESSION_KEY, client.session)

    def test_reset_preserves_manager_session(self):
        response = self.reset()
        self.assertEqual(response.status_code, 204)

        response = self.client.get('/')

        self.assertTrue(
            response.wsgi_request.user.is_authenticated,
        )

    def test_password_confirmation_mismatch_is_rejected(self):
        response = self.reset(confirm_password='Different-Password!')

        self.assertEqual(response.status_code, 400)
        self.assertTrue(
            self.fresh_employee().check_password(self.OLD_PASSWORD),
        )

    def test_weak_password_is_rejected(self):
        response = self.reset(
            new_password='123',
            confirm_password='123',
        )

        self.assertEqual(response.status_code, 400)

    def test_current_password_is_rejected(self):
        response = self.reset(
            new_password=self.OLD_PASSWORD,
            confirm_password=self.OLD_PASSWORD,
        )

        self.assertEqual(response.status_code, 400)

    def test_personnel_number_as_password_is_rejected(self):
        response = self.reset(
            new_password=self.employee.username,
            confirm_password=self.employee.username,
        )

        self.assertEqual(response.status_code, 400)

    def test_invalid_reset_preserves_auth_version(self):
        version = self.fresh_employee().auth_version

        response = self.reset(confirm_password='Mismatch')

        self.assertEqual(response.status_code, 400)
        self.assertEqual(
            self.fresh_employee().auth_version,
            version,
        )

    def test_employee_cannot_reset_password(self):
        self.client.force_login(self.employee)

        response = self.reset()

        self.assertEqual(response.status_code, 403)

    def test_custom_permission_without_hr_role_cannot_reset(self):
        operator = CustomUser.objects.create_user(
            username='custom-reset-operator',
            must_change_password=False,
        )

        operator.user_permissions.add(
            Permission.objects.get(
                content_type__app_label='core',
                codename='change_customuser',
            ),
        )

        self.client.force_login(operator)

        response = self.reset()

        self.assertEqual(response.status_code, 403)

    def test_hr_cannot_reset_superuser_password(self):
        admin = CustomUser.objects.create_user(
            username='protected-reset-admin',
            password=self.OLD_PASSWORD,
            is_staff=True,
            is_superuser=True,
        )

        self.url = reverse(
            'employee-reset-password',
            kwargs={'pk': admin.pk},
        )

        response = self.reset()

        self.assertEqual(response.status_code, 403)

        admin.refresh_from_db()

        self.assertTrue(admin.check_password(self.OLD_PASSWORD))

    def test_hr_cannot_reset_own_password(self):
        self.url = reverse(
            'employee-reset-password',
            kwargs={'pk': self.manager.pk},
        )

        response = self.reset()

        self.assertEqual(response.status_code, 403)

    def test_reset_creates_audit_log_without_credentials(self):
        response = self.reset()
        self.assertEqual(response.status_code, 204)

        entry = LogEntry.objects.get(
            user=self.manager,
            object_id=str(self.employee.pk),
            change_message='Employee password reset by administrator.',
        )

        employee = self.fresh_employee()

        self.assertNotIn(self.NEW_PASSWORD, entry.change_message)
        self.assertNotIn(self.OLD_PASSWORD, entry.change_message)
        self.assertNotIn(employee.password, entry.change_message)

    def test_audit_failure_rolls_back_password_reset(self):
        before = self.fresh_employee()

        with (
            patch(
                'core.views.employees.LogEntry.objects.create',
                side_effect=RuntimeError('Forced audit failure'),
            ),
            self.assertRaises(RuntimeError),
        ):
            self.reset()

        after = self.fresh_employee()

        self.assertEqual(after.password, before.password)
        self.assertEqual(after.auth_version, before.auth_version)
        self.assertEqual(
            after.must_change_password,
            before.must_change_password,
        )

    def test_superuser_can_reset_employee_password(self):
        admin = CustomUser.objects.create_user(
            username='authorized-reset-admin',
            is_superuser=True,
            is_staff=True,
        )

        self.client.force_login(admin)

        response = self.reset()

        self.assertEqual(response.status_code, 204)
        self.assertTrue(
            self.fresh_employee().check_password(
                self.NEW_PASSWORD,
            ),
        )

    def test_hr_without_change_permission_cannot_reset(self):
        from core.roles import HR_FOOD_ROLE

        permission = Permission.objects.get(
            content_type__app_label='core',
            codename='change_customuser',
        )

        Group.objects.get(
            name=HR_FOOD_ROLE,
        ).permissions.remove(permission)

        self.manager.user_permissions.remove(permission)

        response = self.reset()

        self.assertEqual(response.status_code, 403)

        self.assertTrue(
            self.fresh_employee().check_password(
                self.OLD_PASSWORD,
            ),
        )

    def test_reset_requires_csrf_token(self):
        client = Client(enforce_csrf_checks=True)
        client.force_login(self.manager)

        payload = {
            'new_password': self.NEW_PASSWORD,
            'confirm_password': self.NEW_PASSWORD,
        }

        response = client.post(
            self.url,
            payload,
            content_type='application/json',
        )

        self.assertEqual(response.status_code, 403)

        self.assertTrue(
            self.fresh_employee().check_password(
                self.OLD_PASSWORD,
            ),
        )

        csrf_response = client.get(
            reverse('auth-csrf'),
        )

        response = client.post(
            self.url,
            payload,
            content_type='application/json',
            HTTP_X_CSRFTOKEN=csrf_response.json()['csrf_token'],
        )

        self.assertEqual(response.status_code, 204)

    def test_anonymous_user_cannot_reset_password(self):
        self.client.logout()

        response = self.reset()

        self.assertEqual(response.status_code, 403)

    def test_viewer_only_cannot_reset_password(self):
        viewer = CustomUser.objects.create_user(
            username='viewer-reset-test',
            must_change_password=False,
        )

        viewer.groups.add(
            Group.objects.get(name=VIEWER_ROLE),
        )

        self.client.force_login(viewer)

        response = self.reset()

        self.assertEqual(response.status_code, 403)
