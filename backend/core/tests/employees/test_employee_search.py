from django.contrib.auth.models import Group, Permission
from django.db import connection
from django.test import TestCase
from django.test.utils import CaptureQueriesContext
from django.urls import reverse

from base64 import b64encode
from urllib.parse import urlsplit

from core.models import CustomUser, Profile
from core.roles import EMPLOYEE_ROLE, VIEWER_ROLE
from core.tests.employees.test_employee_api import create_hr_food_user


class EmployeeSearchTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.manager = create_hr_food_user()

        cls.employee_role = Group.objects.get(name=EMPLOYEE_ROLE)
        cls.viewer_role = Group.objects.get(name=VIEWER_ROLE)

        cls.employee = cls.create_user(
            '001234',
            'Ahmad',
            'Mohammadi',
        )

        cls.employee.groups.add(
            cls.employee_role,
            cls.viewer_role,
        )

        cls.inactive_employee = cls.create_user(
            '009876',
            'Ali',
            'Ahmadi',
            is_active=False,
        )

        cls.inactive_employee.groups.add(cls.employee_role)

    @classmethod
    def create_user(
        cls,
        username,
        first_name,
        last_name,
        *,
        is_active=True,
    ):
        user = CustomUser.objects.create_user(
            username=username,
            first_name=first_name,
            last_name=last_name,
            is_active=is_active,
            must_change_password=False,
        )

        profile = Profile.objects.get(user=user)
        assert profile.personnel_number == username

        return user

    def setUp(self):
        self.client.force_login(self.manager)
        self.url = reverse('employee-search')

    def search(self, **params):
        response = self.client.get(self.url, params)
        self.assertEqual(response.status_code, 200, response.content)
        return response.json()

    def follow_cursor(self, url):
        self.assertIsNotNone(url)

        parsed = urlsplit(url)
        response = self.client.get(
            f'{parsed.path}?{parsed.query}',
        )

        self.assertEqual(response.status_code, 200, response.content)
        return response.json()

    def assert_no_count_or_offset(self, queries):
        for query in queries:
            sql = query['sql'].upper()

            if not sql.lstrip().startswith('SELECT'):
                continue

            self.assertNotRegex(
                sql,
                r'\bCOUNT\s*\(',
            )

            self.assertNotRegex(
                sql,
                r'\bOFFSET\s+\d+',
            )

    def test_search_by_personnel_number(self):
        data = self.search(q='001234')

        self.assertEqual(len(data['results']), 1)
        self.assertEqual(
            data['results'][0]['id'],
            self.employee.pk,
        )

    def test_search_by_first_name(self):
        data = self.search(q='Ahmad')
        self.assertEqual(len(data['results']), 2)

    def test_search_by_last_name(self):
        data = self.search(q='Mohammadi')
        self.assertEqual(len(data['results']), 1)

    def test_search_by_full_name(self):
        data = self.search(q='Ahmad Mohammadi')

        self.assertEqual(len(data['results']), 1)
        self.assertEqual(
            data['results'][0]['id'],
            self.employee.pk,
        )

    def test_search_by_reversed_full_name(self):
        data = self.search(q='Mohammadi Ahmad')
        self.assertEqual(len(data['results']), 1)

    def test_search_is_case_insensitive(self):
        data = self.search(q='MOHAMMADI')
        self.assertEqual(len(data['results']), 1)

    def test_search_includes_inactive_employees(self):
        data = self.search(q='009876')

        self.assertEqual(len(data['results']), 1)
        self.assertFalse(data['results'][0]['is_active'])

    def test_search_returns_multiple_roles(self):
        data = self.search(q='001234')

        self.assertEqual(
            data['results'][0]['roles'],
            ['Employee', 'Viewer'],
        )

    def test_search_returns_empty_results(self):
        data = self.search(q='no-matching-employee')

        self.assertEqual(data['results'], [])
        self.assertIsNone(data['next'])
        self.assertIsNone(data['previous'])

    def test_cursor_response_has_no_count(self):
        data = self.search(limit=1)

        self.assertEqual(
            set(data),
            {'next', 'previous', 'results'},
        )

    def test_cursor_forward_and_backward(self):
        first = self.search(q='Ahmad', limit=1)

        self.assertEqual(
            first['results'][0]['id'],
            self.employee.pk,
        )
        self.assertIsNone(first['previous'])

        second = self.follow_cursor(first['next'])

        self.assertEqual(
            second['results'][0]['id'],
            self.inactive_employee.pk,
        )
        self.assertIsNone(second['next'])

        previous = self.follow_cursor(second['previous'])

        self.assertEqual(
            previous['results'],
            first['results'],
        )

    def test_cursor_preserves_search_filter(self):
        self.create_user(
            'excluded-001',
            'Reza',
            'Karimi',
        )

        first = self.search(q='Ahmad', limit=1)
        second = self.follow_cursor(first['next'])

        self.assertEqual(
            second['results'][0]['id'],
            self.inactive_employee.pk,
        )
        self.assertIsNone(second['next'])

    def test_cursor_after_insert_has_no_duplicates(self):
        first = self.search(q='Ahmad', limit=1)

        inserted = self.create_user(
            'inserted-001',
            'Ahmad',
            'Karimi',
        )

        second = self.follow_cursor(first['next'])
        third = self.follow_cursor(second['next'])

        ids = [
            first['results'][0]['id'],
            second['results'][0]['id'],
            third['results'][0]['id'],
        ]

        self.assertEqual(
            ids,
            [
                self.employee.pk,
                self.inactive_employee.pk,
                inserted.pk,
            ],
        )

        self.assertEqual(len(ids), len(set(ids)))
        self.assertIsNone(third['next'])

    def test_cursor_survives_deleted_anchor(self):
        first = self.search(q='Ahmad', limit=1)
        next_url = first['next']

        self.employee.delete()

        second = self.follow_cursor(next_url)

        self.assertEqual(
            second['results'][0]['id'],
            self.inactive_employee.pk,
        )

    def test_search_has_no_count_or_offset_query(self):
        with CaptureQueriesContext(connection) as first_queries:
            first = self.search(q='Ahmad', limit=1)

        self.assert_no_count_or_offset(first_queries)

        with CaptureQueriesContext(connection) as next_queries:
            second = self.follow_cursor(first['next'])

        self.assert_no_count_or_offset(next_queries)

        self.assertEqual(
            second['results'][0]['id'],
            self.inactive_employee.pk,
        )

        employee_queries = [query['sql'] for query in next_queries if 'FROM "core_customuser"' in query['sql']]

        self.assertTrue(
            any('"core_customuser"."id" >' in sql for sql in employee_queries),
            employee_queries,
        )

    def test_backward_cursor_has_no_offset_query(self):
        first = self.search(q='Ahmad', limit=1)
        second = self.follow_cursor(first['next'])

        with CaptureQueriesContext(connection) as queries:
            self.follow_cursor(second['previous'])

        self.assert_no_count_or_offset(queries)

    def test_invalid_cursor_offset_rejected(self):
        cursor = b64encode(b'o=invalid').decode('ascii')

        response = self.client.get(
            self.url,
            {'cursor': cursor},
        )

        self.assertEqual(response.status_code, 404)

    def test_search_rejects_excessive_query_length(self):
        response = self.client.get(
            self.url,
            {'q': 'a' * 101},
        )

        self.assertEqual(response.status_code, 400)

    def test_search_does_not_expose_sensitive_fields(self):
        employee = self.search(q='001234')['results'][0]

        self.assertNotIn('password', employee)
        self.assertNotIn('national_id', employee)
        self.assertNotIn('user_permissions', employee)

    def test_ordinary_employee_cannot_search_users(self):
        self.client.force_login(self.employee)

        response = self.client.get(self.url)

        self.assertEqual(response.status_code, 403)

    def test_viewer_only_cannot_search_users(self):
        self.employee.groups.set([self.viewer_role])
        self.client.force_login(self.employee)

        response = self.client.get(self.url)

        self.assertEqual(response.status_code, 403)

    def test_existing_employee_list_remains_unpaginated(self):
        response = self.client.get(reverse('employee-list'))

        self.assertEqual(response.status_code, 200)
        self.assertIsInstance(response.json(), list)
        self.assertNotIn('roles', response.json()[0])

    def test_search_has_no_per_employee_queries(self):
        with CaptureQueriesContext(connection) as small:
            first = self.search(q='Ahmad', limit=100)

        self.assertEqual(len(first['results']), 2)

        for index in range(25):
            user = self.create_user(
                f'bulk-{index:03d}',
                'Ahmad',
                'Employee',
            )
            user.groups.add(self.employee_role)

        with CaptureQueriesContext(connection) as large:
            second = self.search(q='Ahmad', limit=100)

        self.assertEqual(len(second['results']), 27)

        self.assertEqual(
            len(small),
            len(large),
            'Employee search query count must not grow with results.',
        )

        self.assert_no_count_or_offset(large)

    def capabilities(self, user):
        row = self.search(q=user.username)['results'][0]
        self.assertEqual(row['id'], user.pk)
        return row['capabilities']

    def assert_capabilities(self, user, *, edit=False, reset=False, viewer=False, groups=False):
        self.assertEqual(
            self.capabilities(user),
            {
                'can_edit': edit,
                'can_reset_password': reset,
                'can_manage_viewer_role': viewer,
                'can_manage_groups': groups,
            },
        )

    def test_search_capabilities_regular_and_inactive_employee(self):
        for employee in (self.employee, self.inactive_employee):
            with self.subTest(employee=employee.pk):
                self.assert_capabilities(employee, edit=True, reset=True, viewer=True)

    def test_search_capabilities_viewer_only(self):
        self.employee.groups.set([self.viewer_role])
        self.assert_capabilities(self.employee, edit=True, reset=True)

    def test_search_capabilities_self(self):
        self.assert_capabilities(self.manager)

    def test_search_capabilities_staff_and_superuser(self):
        self.employee.is_staff = True
        self.employee.save(update_fields=['is_staff'])
        self.assert_capabilities(self.employee)

        self.inactive_employee.is_superuser = True
        self.inactive_employee.save(update_fields=['is_superuser'])
        self.assert_capabilities(self.inactive_employee)

    def test_search_capabilities_custom_group_target(self):
        self.employee.groups.add(Group.objects.create(name='CustomRole'))
        self.assert_capabilities(self.employee)

    def test_search_capabilities_direct_permission_target(self):
        permission = Permission.objects.get(content_type__app_label='core', codename='view_customuser')
        self.employee.user_permissions.add(permission)
        self.assert_capabilities(self.employee)

    def test_search_capabilities_read_only_actor(self):
        actor = self.create_user('search-reader', 'Search', 'Reader')
        actor.user_permissions.add(
            Permission.objects.get(content_type__app_label='core', codename='view_customuser'),
        )
        self.client.force_login(actor)
        self.assert_capabilities(self.employee)

    def test_search_capabilities_custom_editor_cannot_reset_or_manage_viewer(self):
        actor = self.create_user('search-editor', 'Search', 'Editor')
        actor.user_permissions.add(
            *Permission.objects.filter(
                content_type__app_label='core',
                codename__in=('view_customuser', 'change_customuser'),
            ),
        )
        self.client.force_login(actor)
        self.assert_capabilities(self.employee, edit=True)

    def test_search_capabilities_superuser_matches_target_restrictions(self):
        actor = self.create_user('search-superuser', 'Search', 'Superuser')
        actor.is_staff = True
        actor.is_superuser = True
        actor.save(update_fields=['is_staff', 'is_superuser'])
        self.client.force_login(actor)

        self.assert_capabilities(self.employee, edit=True, reset=True, viewer=True, groups=True)
        self.assert_capabilities(self.manager, edit=True, reset=True, groups=True)

        self.manager.is_staff = False
        self.manager.save(update_fields=['is_staff'])

        self.assert_capabilities(self.manager, edit=True, reset=True, groups=True)
        self.assert_capabilities(actor, edit=True)
