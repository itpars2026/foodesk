from django.db import IntegrityError, transaction
from django.test import TestCase, TransactionTestCase

from datetime import date

from food.models import Food, Menu, MenuCategory


class MenuCategoryTests(TestCase):
    def test_categories_are_not_seeded(self):
        self.assertEqual(
            list(MenuCategory.objects.values_list('slug', flat=True)),
            [],
        )

    def test_different_categories_can_share_a_service_date(self):
        food = Food.objects.create(name='Test food', price=1000, container_price=100)
        iranian = MenuCategory.objects.create(name='آزمایشی یک', slug='first', sort_order=1)
        foreign = MenuCategory.objects.create(name='آزمایشی دو', slug='second', sort_order=2)
        service_date = date(2099, 1, 2)
        iranian_menu = Menu.objects.create(date=service_date, food=food, category=iranian)
        foreign_menu = Menu.objects.create(date=service_date, food=food, category=foreign)
        self.assertNotEqual(iranian_menu.pk, foreign_menu.pk)

        with self.assertRaises(IntegrityError), transaction.atomic():
            Menu.objects.create(date=service_date, food=food, category=iranian)

    def test_additional_category_without_schema_change(self):
        category = MenuCategory.objects.create(name='رژیمی', slug='diet', sort_order=3)
        food = Food.objects.create(name='Diet food', price=800, container_price=100)
        menu = Menu.objects.create(date=date(2099, 1, 3), food=food, category=category)
        self.assertEqual(menu.category.slug, 'diet')


class MenuCategoryAPITests(TestCase):
    url = '/api/v1/menu-categories'

    def setUp(self):
        from rest_framework.test import APIClient

        from django.contrib.auth import get_user_model

        self.client = APIClient()

        self.actor = get_user_model().objects.create_user(
            username='category-api-admin',
            password='test-password',
            is_superuser=True,
            is_staff=True,
            must_change_password=False,
        )

        self.client.force_authenticate(user=self.actor)

    def create_category(self, name='غذای ویژه', **fields):
        response = self.client.post(
            self.url,
            {'name': name, **fields},
            format='json',
        )

        self.assertEqual(response.status_code, 201, response.data)

        return MenuCategory.objects.get(pk=response.data['id'])

    def test_create_category_with_automatic_short_slug(self):
        category = self.create_category(
            sort_order=3,
            is_active=True,
        )

        self.assertEqual(category.name, 'غذای ویژه')
        self.assertEqual(category.slug, f'c{category.pk}')
        self.assertEqual(category.sort_order, 3)
        self.assertTrue(category.is_active)

    def test_reject_duplicate_normalized_category_name(self):
        self.create_category('غذای ایرانی')

        response = self.client.post(
            self.url,
            {'name': '  غذای   ايراني  '},
            format='json',
        )

        self.assertEqual(response.status_code, 400)
        self.assertIn('name', response.data)
        self.assertEqual(MenuCategory.objects.count(), 1)

    def test_reject_name_conflicting_with_existing_slug(self):
        MenuCategory.objects.create(
            name='غذای اول',
            slug='first-food',
        )

        response = self.client.post(
            self.url,
            {'name': 'FIRST-FOOD'},
            format='json',
        )

        self.assertEqual(response.status_code, 400)
        self.assertEqual(MenuCategory.objects.count(), 1)

    def test_update_category_preserves_slug(self):
        category = self.create_category()

        original_slug = category.slug

        response = self.client.patch(
            f'{self.url}/{category.pk}',
            {
                'name': 'غذای جدید',
                'sort_order': 5,
            },
            format='json',
        )

        self.assertEqual(response.status_code, 200, response.data)

        category.refresh_from_db()

        self.assertEqual(category.name, 'غذای جدید')
        self.assertEqual(category.sort_order, 5)
        self.assertEqual(category.slug, original_slug)

    def test_reject_manual_slug_on_create_and_update(self):
        response = self.client.post(
            self.url,
            {'name': 'غذای اول', 'slug': 'manual'},
            format='json',
        )

        self.assertEqual(response.status_code, 400)

        category = self.create_category()
        original_slug = category.slug

        response = self.client.patch(
            f'{self.url}/{category.pk}',
            {'slug': 'changed'},
            format='json',
        )

        self.assertEqual(response.status_code, 400)

        category.refresh_from_db()

        self.assertEqual(category.slug, original_slug)

    def test_deactivate_category_preserves_existing_menu(self):
        category = self.create_category()

        food = Food.objects.create(
            name='Existing food',
            price=100000,
            container_price=10000,
        )

        menu = Menu.objects.create(
            date=date(2099, 1, 2),
            food=food,
            category=category,
            food_price=150000,
        )

        response = self.client.patch(
            f'{self.url}/{category.pk}',
            {'is_active': False},
            format='json',
        )

        self.assertEqual(response.status_code, 200, response.data)

        category.refresh_from_db()
        menu.refresh_from_db()

        self.assertFalse(category.is_active)
        self.assertEqual(menu.category_id, category.pk)
        self.assertEqual(menu.food_price, 150000)

        response = self.client.get(self.url)

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data, [])

        response = self.client.get(
            self.url,
            {'include_inactive': 'true'},
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.data), 1)
        self.assertFalse(response.data[0]['is_active'])

        response = self.client.patch(
            f'{self.url}/{category.pk}',
            {'is_active': True},
            format='json',
        )

        self.assertEqual(response.status_code, 200)

        category.refresh_from_db()
        self.assertTrue(category.is_active)

    def test_cannot_create_menu_with_inactive_category(self):
        category = self.create_category(is_active=False)

        food = Food.objects.create(
            name='Test food',
            price=100000,
            container_price=10000,
        )

        response = self.client.post(
            '/api/v1/menus',
            {
                'date': '2099-01-02',
                'food': food.pk,
                'category': category.pk,
            },
            format='json',
        )

        self.assertEqual(response.status_code, 400)
        self.assertIn('category', response.data)
        self.assertFalse(Menu.objects.exists())

    def test_employee_cannot_manage_categories(self):
        from django.contrib.auth import get_user_model

        category = self.create_category()

        employee = get_user_model().objects.create_user(
            username='category-employee',
            password='test-password',
            must_change_password=False,
        )

        self.client.force_authenticate(user=employee)

        self.assertEqual(
            self.client.get(self.url).status_code,
            200,
        )

        self.assertEqual(
            self.client.get(
                self.url,
                {'include_inactive': 'true'},
            ).status_code,
            403,
        )

        self.assertEqual(
            self.client.post(
                self.url,
                {'name': 'Unauthorized'},
                format='json',
            ).status_code,
            403,
        )

        self.assertEqual(
            self.client.patch(
                f'{self.url}/{category.pk}',
                {'name': 'Unauthorized'},
                format='json',
            ).status_code,
            403,
        )

        self.assertEqual(MenuCategory.objects.count(), 1)

        category.refresh_from_db()
        self.assertEqual(category.name, 'غذای ویژه')

    def test_delegated_category_permissions(self):
        from django.contrib.auth import get_user_model
        from django.contrib.auth.models import Group, Permission

        actor = get_user_model().objects.create_user(
            username='category-manager',
            password='test-password',
            must_change_password=False,
        )

        group = Group.objects.create(name='Category managers')

        group.permissions.set(
            Permission.objects.filter(
                content_type__app_label='food',
                codename__in=(
                    'view_menucategory',
                    'add_menucategory',
                    'change_menucategory',
                ),
            )
        )

        actor.groups.add(group)

        self.client.force_authenticate(user=actor)

        category = self.create_category()

        response = self.client.patch(
            f'{self.url}/{category.pk}',
            {'name': 'Delegated category'},
            format='json',
        )

        self.assertEqual(response.status_code, 200, response.data)

        category.refresh_from_db()

        self.assertEqual(category.name, 'Delegated category')

    def test_category_cannot_be_deleted_through_api(self):
        category = self.create_category()

        response = self.client.delete(
            f'{self.url}/{category.pk}',
        )

        self.assertEqual(response.status_code, 405)
        self.assertTrue(MenuCategory.objects.filter(pk=category.pk).exists())


class MenuCategoryConcurrencyTests(TransactionTestCase):
    def test_concurrent_normalized_names_allow_only_one_create(self):
        from rest_framework.test import APIClient

        from django.contrib.auth import get_user_model
        from django.db import connection, connections

        from concurrent.futures import ThreadPoolExecutor
        from queue import Queue
        from time import monotonic, sleep

        actor = get_user_model().objects.create_user(
            username='category-concurrency-admin',
            password='test-password',
            is_superuser=True,
            is_staff=True,
            must_change_password=False,
        )

        url = '/api/v1/menu-categories'
        ready = Queue()

        client = APIClient()
        client.force_authenticate(user=actor)

        def worker():
            connections.close_all()

            try:
                worker_client = APIClient()
                worker_client.force_authenticate(user=get_user_model().objects.get(pk=actor.pk))

                with transaction.atomic():
                    with connection.cursor() as cursor:
                        cursor.execute("SET LOCAL lock_timeout = '10s'")
                        cursor.execute("SET LOCAL statement_timeout = '15s'")
                        cursor.execute('SELECT pg_backend_pid()')
                        ready.put(cursor.fetchone()[0])

                    response = worker_client.post(
                        url,
                        {'name': 'غذای ايراني'},
                        format='json',
                    )

                    return response.status_code, response.data
            finally:
                connections.close_all()

        with ThreadPoolExecutor(max_workers=1) as executor:
            with transaction.atomic():
                with connection.cursor() as cursor:
                    cursor.execute('SELECT pg_backend_pid()')
                    blocker_pid = cursor.fetchone()[0]

                first = client.post(
                    url,
                    {'name': 'غذای ایرانی'},
                    format='json',
                )

                self.assertEqual(first.status_code, 201, first.data)

                future = executor.submit(worker)
                worker_pid = ready.get(timeout=5)

                self.assertNotEqual(worker_pid, blocker_pid)

                deadline = monotonic() + 5
                blocked = False

                while monotonic() < deadline:
                    if future.done():
                        self.fail(f'Worker completed before blocking: {future.result()}')

                    with connection.cursor() as cursor:
                        cursor.execute(
                            'SELECT pg_blocking_pids(%s)',
                            [worker_pid],
                        )
                        blockers = cursor.fetchone()[0]

                    if blocker_pid in blockers:
                        blocked = True
                        break

                    sleep(0.02)

                self.assertTrue(blocked)

            status, data = future.result(timeout=20)

        self.assertEqual(status, 400, data)
        self.assertIn('name', data)
        self.assertEqual(MenuCategory.objects.count(), 1)

        category = MenuCategory.objects.get()
        self.assertEqual(category.name, 'غذای ایرانی')
        self.assertEqual(category.slug, f'c{category.pk}')
