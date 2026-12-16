from django.contrib.auth.models import Group, Permission
from django.test import TestCase
from django.urls import reverse

from core.models import Building, CustomUser, Department
from core.roles import HR_FOOD_ROLE
from core.services import create_employee
from food.models import Food, Menu, MenuCategory, MenuStatus


def create_hr_food_user() -> CustomUser:
    user = CustomUser.objects.create_user(
        username='hr-food-api',
        password='Admin-Safe-Password-2026',
        is_staff=True,
    )
    user.groups.add(Group.objects.get(name=HR_FOOD_ROLE))
    return user


class FoodAPITests(TestCase):
    def test_hr_food_can_create_food_but_cannot_supply_total_price(self):
        self.client.force_login(create_hr_food_user())

        response = self.client.post(
            reverse('food-list'),
            {
                'name': 'Ghormeh sabzi',
                'price': 1_000_000,
                'container_price': 100_000,
                'total_price': 1,
            },
        )

        assert response.status_code == 201
        assert response.json()['total_price'] == 1_100_000
        assert Food.objects.get().total_price == 1_100_000

    def test_hr_food_can_create_side_and_drink(self):
        self.client.force_login(create_hr_food_user())

        side_response = self.client.post(reverse('side-list'), {'name': 'Salad', 'price': 200_000})
        drink_response = self.client.post(reverse('drink-list'), {'name': 'Doogh', 'price': 150_000})

        assert side_response.status_code == 201
        assert drink_response.status_code == 201

    def test_menu_defaults_to_available_and_exposes_food_name(self):
        self.client.force_login(create_hr_food_user())
        food = Food.objects.create(name='Ghormeh sabzi', price=1_000_000, container_price=100_000)
        category = MenuCategory.objects.create(name='نوع اول', slug='type-1', sort_order=1)

        response = self.client.post(
            reverse('menu-list'),
            {'date': '2026-11-05', 'food': food.pk, 'category': category.pk},
        )

        assert response.status_code == 201
        assert response.json()['status'] == MenuStatus.AVAILABLE
        assert response.json()['food_name'] == 'Ghormeh sabzi'
        assert response.json()['category'] == category.pk

    def test_menu_rejects_unknown_status(self):
        self.client.force_login(create_hr_food_user())
        food = Food.objects.create(name='Ghormeh sabzi', price=1_000_000, container_price=100_000)

        response = self.client.post(
            reverse('menu-list'),
            {'date': '2026-11-05', 'food': food.pk, 'status': 'bad'},
        )

        assert response.status_code == 400
        assert 'status' in response.json()

    def test_menu_rejects_direct_holiday_status(self):
        self.client.force_login(create_hr_food_user())

        food = Food.objects.create(
            name='Holiday status test',
            price=100_000,
            container_price=10_000,
        )

        category = MenuCategory.objects.create(
            name='Holiday status category',
            slug='holiday-status-test',
        )

        response = self.client.post(
            reverse('menu-list'),
            {
                'date': '2099-01-05',
                'food': food.pk,
                'category': category.pk,
                'status': 'hol',
            },
        )

        assert response.status_code == 400
        assert 'status' in response.json()
        assert not Menu.objects.filter(
            category=category,
        ).exists()

    def test_catalog_rejects_negative_price(self):
        self.client.force_login(create_hr_food_user())

        response = self.client.post(
            reverse('food-list'),
            {'name': 'Invalid food', 'price': -1, 'container_price': 100_000},
        )

        assert response.status_code == 400
        assert 'price' in response.json()

    def test_employee_can_read_catalog_but_cannot_manage_it(self):
        Building.objects.get_or_create(
            number='07',
            defaults={'is_active': True},
        )
        Department.objects.get_or_create(
            number='003',
            defaults={'is_active': True},
        )

        employee = create_employee(
            national_id='0012345678',
            personnel_number='001234',
            building_number='07',
            department_number='003',
        )
        employee.must_change_password = False
        employee.save(update_fields=('must_change_password',))
        self.client.force_login(employee)

        read_response = self.client.get(reverse('food-list'))
        write_response = self.client.post(
            reverse('food-list'),
            {'name': 'New food', 'price': 10, 'container_price': 1},
        )

        assert read_response.status_code == 200
        assert write_response.status_code == 403

    def test_custom_group_can_create_but_not_edit_food(self):
        group = Group.objects.create(name='FoodManager')

        add_permission = Permission.objects.get(
            content_type__app_label='food',
            codename='add_food',
        )
        group.permissions.add(add_permission)

        user = CustomUser.objects.create_user(
            username='food-manager-test',
            password='TestPassword2026!',
            must_change_password=False,
        )
        user.groups.add(group)

        self.client.force_login(user)

        create_response = self.client.post(
            reverse('food-list'),
            {
                'name': 'Custom Group Food',
                'price': 100_000,
                'container_price': 10_000,
            },
        )

        self.assertEqual(
            create_response.status_code,
            201,
            create_response.content,
        )

        food = Food.objects.get(name='Custom Group Food')

        update_response = self.client.patch(
            reverse('food-detail', kwargs={'pk': food.pk}),
            {'name': 'Unauthorized Change'},
            content_type='application/json',
        )

        self.assertEqual(update_response.status_code, 403)

        food.refresh_from_db()
        self.assertEqual(food.name, 'Custom Group Food')
