from django.contrib.auth.models import Group, Permission
from django.test import TestCase
from django.urls import reverse

from core.models import Building, CustomUser, Department, Profile
from core.roles import HR_FOOD_ROLE
from core.services import create_employee


def create_hr_food_user() -> CustomUser:
    user = CustomUser.objects.create_user(
        username='hr-001',
        password='Admin-Safe-Password-2026',
        is_staff=True,
    )
    user.groups.add(Group.objects.get(name=HR_FOOD_ROLE))
    return user


class EmployeeAPITests(TestCase):
    @classmethod
    def setUpTestData(cls):
        for number in ('07', '08'):
            Building.objects.create(number=number, is_active=True)

        for number in ('003', '004'):
            Department.objects.create(number=number, is_active=True)

    def create_test_employee(self):
        return create_employee(
            national_id='0012345678',
            personnel_number='001234',
            building_number='07',
            department_number='003',
        )

    def test_hr_food_can_create_employee_with_initial_password(self):
        self.client.force_login(create_hr_food_user())

        response = self.client.post(
            reverse('employee-list'),
            {
                'personnel_number': '001234',
                'national_id': '0012345678',
                'building_number': '07',
                'department_number': '003',
            },
        )

        self.assertEqual(response.status_code, 201, response.content)

        employee = CustomUser.objects.get(username='001234')
        self.assertTrue(employee.check_password('0012345678'))
        self.assertFalse(employee.check_password('001234'))
        self.assertTrue(employee.must_change_password)
        self.assertEqual(employee.first_name, '')
        self.assertEqual(employee.last_name, '')

        data = response.json()
        self.assertEqual(data['personnel_number'], '001234')
        self.assertEqual(data['first_name'], '')
        self.assertEqual(data['last_name'], '')
        self.assertNotIn('national_id', data)
        self.assertNotIn('password', data)

    def test_hr_food_can_edit_and_deactivate_employee_without_resetting_password(self):
        hr_food = create_hr_food_user()
        employee = self.create_test_employee()
        self.client.force_login(hr_food)

        response = self.client.patch(
            reverse('employee-detail', kwargs={'pk': employee.pk}),
            {
                'personnel_number': '009876',
                'building_number': '08',
                'is_active': False,
            },
            content_type='application/json',
        )

        self.assertEqual(response.status_code, 200, response.content)

        employee.refresh_from_db()
        self.assertEqual(employee.username, '009876')
        self.assertEqual(employee.profile.building.number, '08')
        self.assertFalse(employee.is_active)
        self.assertTrue(employee.check_password('0012345678'))
        self.assertFalse(employee.check_password('009876'))

    def test_employee_cannot_access_employee_management(self):
        employee = self.create_test_employee()
        employee.must_change_password = False
        employee.save(update_fields=('must_change_password',))
        self.client.force_login(employee)

        response = self.client.get(reverse('employee-list'))

        self.assertEqual(response.status_code, 403)

    def test_duplicate_personnel_number_returns_validation_error(self):
        self.client.force_login(create_hr_food_user())
        self.create_test_employee()

        response = self.client.post(
            reverse('employee-list'),
            {
                'personnel_number': '001234',
                'national_id': '0012345678',
                'building_number': '08',
                'department_number': '004',
            },
        )

        self.assertEqual(response.status_code, 400, response.content)
        self.assertIn('personnel_number', response.json())

    def test_create_employee_requires_national_id(self):
        self.client.force_login(create_hr_food_user())

        response = self.client.post(
            reverse('employee-list'),
            {
                'personnel_number': '001234',
                'building_number': '07',
                'department_number': '003',
            },
        )

        self.assertEqual(response.status_code, 400, response.content)
        self.assertIn('national_id', response.json())
        self.assertFalse(CustomUser.objects.filter(username='001234').exists())

    def test_create_employee_rejects_invalid_national_id(self):
        self.client.force_login(create_hr_food_user())

        response = self.client.post(
            reverse('employee-list'),
            {
                'personnel_number': '001234',
                'national_id': '12345',
                'building_number': '07',
                'department_number': '003',
            },
        )

        self.assertEqual(response.status_code, 400, response.content)
        self.assertIn('national_id', response.json())
        self.assertFalse(CustomUser.objects.filter(username='001234').exists())

    def test_custom_group_can_create_but_not_edit_employee(self):
        group = Group.objects.create(name='PersonnelOperator')

        permission = Permission.objects.get(
            content_type__app_label='core',
            codename='add_customuser',
        )
        group.permissions.add(permission)

        operator = CustomUser.objects.create_user(
            username='personnel-operator',
            password='TestPassword2026!',
            must_change_password=False,
        )
        operator.groups.add(group)

        self.client.force_login(operator)

        response = self.client.post(
            reverse('employee-list'),
            {
                'personnel_number': '001234',
                'national_id': '0012345678',
                'building_number': '07',
                'department_number': '003',
            },
        )

        self.assertEqual(response.status_code, 201, response.content)

        employee = CustomUser.objects.get(username='001234')

        update_response = self.client.patch(
            reverse('employee-detail', kwargs={'pk': employee.pk}),
            '{"is_active": false}',
            content_type='application/json',
        )

        self.assertEqual(update_response.status_code, 403)

        employee.refresh_from_db()
        self.assertTrue(employee.is_active)


class EmployeeManagementSecurityTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.manager = create_hr_food_user()

        cls.employee = CustomUser.objects.create_user(
            username='security-employee',
        )

        cls.admin = CustomUser.objects.create_user(
            username='security-admin',
            is_superuser=True,
            is_staff=True,
        )

        cls.staff = CustomUser.objects.create_user(
            username='security-staff',
            is_staff=True,
        )

        cls.other_hr = CustomUser.objects.create_user(
            username='security-hr',
        )
        cls.other_hr.groups.add(
            Group.objects.get(name=HR_FOOD_ROLE),
        )

        cls.custom_operator = CustomUser.objects.create_user(
            username='security-custom',
        )

        custom_group = Group.objects.create(
            name='SecurityCustomOperator',
        )
        cls.custom_operator.groups.add(custom_group)

        cls.direct_permission_user = CustomUser.objects.create_user(
            username='security-direct-permission',
        )

        permission = Permission.objects.get(
            content_type__app_label='core',
            codename='change_customuser',
        )

        cls.direct_permission_user.user_permissions.add(permission)

        for user in (
            cls.manager,
            cls.employee,
            cls.admin,
            cls.staff,
            cls.other_hr,
            cls.custom_operator,
            cls.direct_permission_user,
        ):
            Profile.objects.get_or_create(
                user=user,
                defaults={'personnel_number': user.username},
            )

    def setUp(self):
        self.client.force_login(self.manager)

    def deactivate(self, user):
        return self.client.patch(
            reverse('employee-detail', kwargs={'pk': user.pk}),
            {'is_active': False},
            content_type='application/json',
        )

    def assert_deactivation_denied(self, user):
        response = self.deactivate(user)
        self.assertEqual(response.status_code, 403, response.content)
        user.refresh_from_db()
        self.assertTrue(user.is_active)

    def test_hr_cannot_deactivate_superuser(self):
        self.assert_deactivation_denied(self.admin)

    def test_hr_cannot_deactivate_staff(self):
        self.assert_deactivation_denied(self.staff)

    def test_hr_cannot_deactivate_another_hr(self):
        self.assert_deactivation_denied(self.other_hr)

    def test_hr_cannot_deactivate_self(self):
        self.assert_deactivation_denied(self.manager)

    def test_hr_cannot_deactivate_custom_group_member(self):
        self.assert_deactivation_denied(self.custom_operator)

    def test_hr_cannot_deactivate_direct_permission_user(self):
        self.assert_deactivation_denied(self.direct_permission_user)

    def test_hr_can_deactivate_regular_user(self):
        response = self.deactivate(self.employee)

        self.assertEqual(response.status_code, 200, response.content)

        self.employee.refresh_from_db()
        self.assertFalse(self.employee.is_active)

    def test_superuser_can_manage_protected_user(self):
        self.client.force_login(self.admin)

        response = self.deactivate(self.other_hr)

        self.assertEqual(response.status_code, 200, response.content)

        self.other_hr.refresh_from_db()
        self.assertFalse(self.other_hr.is_active)
