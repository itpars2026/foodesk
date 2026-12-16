from django.contrib.admin.models import CHANGE, LogEntry
from django.contrib.auth.models import Group
from django.contrib.contenttypes.models import ContentType
from django.test import TestCase
from django.urls import reverse

from core.models import CustomUser
from core.roles import EMPLOYEE_ROLE, VIEWER_ROLE
from core.tests.employees.test_employee_api import create_hr_food_user


class EmployeeEditingTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.manager = create_hr_food_user()

        cls.employee = CustomUser.objects.create_user(
            username='employee-edit-001',
            password='Original-Password-2026!',
            first_name='Original',
            last_name='Employee',
        )

        cls.employee.groups.add(
            Group.objects.get(name=EMPLOYEE_ROLE),
            Group.objects.get(name=VIEWER_ROLE),
        )

    def setUp(self):
        self.client.force_login(self.manager)

        self.url = reverse(
            'employee-detail',
            kwargs={'pk': self.employee.pk},
        )

    def patch(self, **data):
        return self.client.patch(
            self.url,
            data,
            content_type='application/json',
        )

    def audit_entries(self):
        return LogEntry.objects.filter(
            content_type=ContentType.objects.get_for_model(CustomUser),
            object_id=str(self.employee.pk),
            action_flag=CHANGE,
        )

    def test_hr_can_edit_employee_names(self):
        response = self.patch(
            first_name='Ahmad',
            last_name='Mohammadi',
        )

        self.assertEqual(response.status_code, 200, response.content)

        self.employee.refresh_from_db()

        self.assertEqual(self.employee.first_name, 'Ahmad')
        self.assertEqual(self.employee.last_name, 'Mohammadi')

        self.assertEqual(response.json()['first_name'], 'Ahmad')
        self.assertEqual(response.json()['last_name'], 'Mohammadi')

    def test_names_are_trimmed(self):
        response = self.patch(
            first_name='  Ahmad  ',
            last_name='  Mohammadi  ',
        )

        self.assertEqual(response.status_code, 200, response.content)

        self.employee.refresh_from_db()

        self.assertEqual(self.employee.first_name, 'Ahmad')
        self.assertEqual(self.employee.last_name, 'Mohammadi')

    def test_partial_name_edit_preserves_other_fields(self):
        old_password = self.employee.password

        response = self.patch(first_name='Updated')

        self.assertEqual(response.status_code, 200, response.content)

        self.employee.refresh_from_db()

        self.assertEqual(self.employee.last_name, 'Employee')
        self.assertEqual(self.employee.username, 'employee-edit-001')
        self.assertEqual(self.employee.password, old_password)

        self.assertEqual(
            set(self.employee.groups.values_list('name', flat=True)),
            {EMPLOYEE_ROLE, VIEWER_ROLE},
        )

    def test_excessive_name_length_is_rejected(self):
        response = self.patch(first_name='a' * 151)

        self.assertEqual(response.status_code, 400)

        self.employee.refresh_from_db()

        self.assertEqual(self.employee.first_name, 'Original')
        self.assertFalse(self.audit_entries().exists())

    def test_edit_creates_audit_log(self):
        response = self.patch(
            first_name='Updated',
            last_name='New',
        )

        self.assertEqual(response.status_code, 200, response.content)

        entry = self.audit_entries().get()

        self.assertEqual(entry.user_id, self.manager.pk)
        self.assertIn('first_name', entry.change_message)
        self.assertIn('last_name', entry.change_message)
        self.assertNotIn(self.employee.password, entry.change_message)
        self.assertNotIn('Original-Password-2026!', entry.change_message)

    def test_noop_update_does_not_create_audit_entry(self):
        response = self.patch(first_name='Original')

        self.assertEqual(response.status_code, 200, response.content)
        self.assertFalse(self.audit_entries().exists())

    def test_deactivation_creates_audit_entry(self):
        response = self.patch(is_active=False)

        self.assertEqual(response.status_code, 200, response.content)

        self.employee.refresh_from_db()
        self.assertFalse(self.employee.is_active)

        entry = self.audit_entries().get()

        self.assertIn('is_active', entry.change_message)

    def test_reactivation_preserves_password_and_roles(self):
        self.employee.is_active = False
        self.employee.save(update_fields=['is_active'])

        password = self.employee.password

        response = self.patch(is_active=True)

        self.assertEqual(response.status_code, 200, response.content)

        self.employee.refresh_from_db()

        self.assertTrue(self.employee.is_active)
        self.assertEqual(self.employee.password, password)

        self.assertEqual(
            set(self.employee.groups.values_list('name', flat=True)),
            {EMPLOYEE_ROLE, VIEWER_ROLE},
        )

        self.assertEqual(self.audit_entries().count(), 1)

    def test_protected_account_cannot_be_renamed(self):
        admin = CustomUser.objects.create_user(
            username='protected-edit-admin',
            is_superuser=True,
            is_staff=True,
            first_name='Protected',
        )

        response = self.client.patch(
            reverse('employee-detail', kwargs={'pk': admin.pk}),
            {'first_name': 'Unauthorized'},
            content_type='application/json',
        )

        self.assertEqual(response.status_code, 403)

        admin.refresh_from_db()

        self.assertEqual(admin.first_name, 'Protected')

        self.assertFalse(
            LogEntry.objects.filter(
                content_type=ContentType.objects.get_for_model(CustomUser),
                object_id=str(admin.pk),
                action_flag=CHANGE,
            ).exists(),
        )

    def test_superuser_cannot_deactivate_self(self):
        admin = CustomUser.objects.create_user(
            username='self-edit-admin',
            is_superuser=True,
            is_staff=True,
            first_name='Original',
        )
        self.client.force_login(admin)
        version = admin.auth_version
        response = self.client.patch(
            reverse('employee-detail', kwargs={'pk': admin.pk}),
            {'is_active': False, 'first_name': 'Rejected'},
            content_type='application/json',
        )
        self.assertEqual(response.status_code, 403)
        admin.refresh_from_db()
        self.assertTrue(admin.is_active)
        self.assertEqual(admin.first_name, 'Original')
        self.assertEqual(admin.auth_version, version)
        self.assertFalse(
            LogEntry.objects.filter(
                content_type=ContentType.objects.get_for_model(CustomUser),
                object_id=str(admin.pk),
                action_flag=CHANGE,
            ).exists(),
        )

    def test_superuser_can_edit_self_without_deactivation(self):
        admin = CustomUser.objects.create_user(
            username='self-edit-allowed',
            is_superuser=True,
            is_staff=True,
        )
        self.client.force_login(admin)
        response = self.client.patch(
            reverse('employee-detail', kwargs={'pk': admin.pk}),
            {'first_name': 'Updated', 'is_active': True},
            content_type='application/json',
        )
        self.assertEqual(response.status_code, 200, response.content)
        admin.refresh_from_db()
        self.assertTrue(admin.is_active)
        self.assertEqual(admin.first_name, 'Updated')
