from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.core.management.base import CommandError
from django.test import TestCase

from datetime import date
from pathlib import Path
import tempfile

from openpyxl import Workbook

from food.models import (
    Food,
    FoodPrice,
    Menu,
    MenuCategory,
    PricingAuditLog,
    PricingPeriod,
)
from food.services.monthly_pricing import MonthlyPricingService


def _save_menu_workbook(path, *, rows, side_rows=(), drink_rows=()):
    workbook = Workbook()
    sheet = workbook.active
    sheet.title = 'Foods'
    sheet.append(
        [
            'date',
            'category',
            'name',
            'price_toman',
            'container_price_toman',
            'special_container_price_toman',
        ]
    )
    for row in rows:
        sheet.append(row)
    sides = workbook.create_sheet('Sides')
    sides.append(['name', 'price_toman'])
    drinks = workbook.create_sheet('Drinks')
    drinks.append(['name', 'price_toman'])
    for row in side_rows:
        sides.append(row)

    for row in drink_rows:
        drinks.append(row)

    workbook.save(path)
    workbook.close()


class MonthlyMenuExcelImportTests(TestCase):
    def setUp(self):
        self.actor = get_user_model().objects.create_user(
            username='monthly-excel-admin',
            password='test-password',
            is_superuser=True,
            is_staff=True,
            must_change_password=False,
        )
        MenuCategory.objects.create(name='دسته آزمایشی', slug='iranian', sort_order=1)
        self._temp_dir = tempfile.TemporaryDirectory()
        self.addCleanup(self._temp_dir.cleanup)
        self.tmp_path = Path(self._temp_dir.name)

    def test_import_monthly_menu_snapshots_monthly_price_and_dry_run_is_read_only(self):
        path = self.tmp_path / 'monthly-menu.xlsx'
        _save_menu_workbook(path, rows=[['2099-01-02', 'iranian', 'Ghormeh sabzi', 1_200_000, 100_000, 200_000]])
        Food.objects.create(name='Ghormeh sabzi', price=1_000_000, container_price=100_000)

        call_command('import_monthly_menu', path, actor=self.actor.username, dry_run=True)
        assert Menu.objects.count() == 0
        assert PricingPeriod.objects.count() == 0
        assert FoodPrice.objects.count() == 0
        assert PricingAuditLog.objects.count() == 0

        call_command('import_monthly_menu', path, actor=self.actor.username)
        menu = Menu.objects.get()
        assert menu.date == date(2099, 1, 2)
        assert menu.food_price == 1_400_000

        price = FoodPrice.objects.get(food=menu.food)

        assert price.price == 1_200_000
        assert price.container_price == 200_000
        assert price.total_price == 1_400_000
        assert not price.period.is_locked

        audit = PricingAuditLog.objects.get(
            period=price.period,
            action=PricingAuditLog.Action.IMPORT,
        )

        assert audit.actor_id == self.actor.pk

        menu.food.refresh_from_db()

        assert menu.food.price == 1_000_000
        assert menu.food.container_price == 100_000

    def test_monthly_import_is_idempotent_and_keeps_prior_menu_dates(self):
        path = self.tmp_path / 'monthly-menu.xlsx'
        _save_menu_workbook(path, rows=[['2099-01-02', 'iranian', 'Ghormeh sabzi', 1_200_000, 100_000, 200_000]])
        food = Food.objects.create(name='Ghormeh sabzi', price=1_000_000, container_price=100_000)
        old_menu = Menu.objects.create(
            category=MenuCategory.objects.get(slug='iranian'), date=date(2098, 12, 2), food=food, food_price=1_050_000
        )

        call_command('import_monthly_menu', path, actor=self.actor.username)
        call_command('import_monthly_menu', path, actor=self.actor.username)

        assert Menu.objects.count() == 2
        old_menu.refresh_from_db()
        assert old_menu.food_price == 1_050_000
        assert PricingPeriod.objects.count() == 1
        assert FoodPrice.objects.count() == 1
        assert (
            PricingAuditLog.objects.filter(
                action=PricingAuditLog.Action.IMPORT,
            ).count()
            == 1
        )

    def test_monthly_import_rejects_duplicate_dates_atomically(self):
        path = self.tmp_path / 'monthly-menu.xlsx'
        _save_menu_workbook(
            path,
            rows=[
                ['2099-01-02', 'iranian', 'Ghormeh sabzi', 1_200_000, 100_000, 200_000],
                ['2099-01-02', 'iranian', 'Ghormeh sabzi', 1_200_000, 100_000, 200_000],
            ],
        )
        Food.objects.create(name='Ghormeh sabzi', price=1_000_000, container_price=100_000)

        with self.assertRaisesRegex(CommandError, 'duplicate menu date'):
            call_command('import_monthly_menu', path, actor=self.actor.username, stderr=None)

        assert Menu.objects.count() == 0

    def test_monthly_import_rejects_changed_existing_date_without_overwriting(self):
        path = self.tmp_path / 'monthly-menu.xlsx'
        _save_menu_workbook(path, rows=[['2099-01-02', 'iranian', 'Ghormeh sabzi', 1_200_000, 100_000, 200_000]])
        food = Food.objects.create(name='Ghormeh sabzi', price=1_000_000, container_price=100_000)
        existing = Menu.objects.create(
            category=MenuCategory.objects.get(slug='iranian'), date=date(2099, 1, 2), food=food, food_price=1_500_000
        )

        import jdatetime

        jalali = jdatetime.date.fromgregorian(
            date=existing.date,
        )

        period = MonthlyPricingService.create_period(
            year=jalali.year,
            month=jalali.month,
            actor=self.actor,
        )

        MonthlyPricingService.set_prices(
            period_id=period.pk,
            actor=self.actor,
            foods=[
                {
                    'food_id': food.pk,
                    'price': 1_300_000,
                    'container_price': 200_000,
                },
            ],
        )

        with self.assertRaisesRegex(CommandError, 'Conflicting monthly price'):
            call_command('import_monthly_menu', path, actor=self.actor.username)

        existing.refresh_from_db()
        assert existing.food_price == 1_500_000

        assert (
            FoodPrice.objects.get(
                period=period,
                food=food,
            ).total_price
            == 1_500_000
        )

    def test_monthly_import_uses_more_expensive_container_price(self):
        path = self.tmp_path / 'monthly-menu.xlsx'
        _save_menu_workbook(path, rows=[['2099-01-02', 'iranian', 'Ghormeh sabzi', 1_200_000, 180_000, 140_000]])
        Food.objects.create(name='Ghormeh sabzi', price=1_000_000, container_price=100_000)

        call_command('import_monthly_menu', path, actor=self.actor.username)

        assert Menu.objects.get().food_price == 1_380_000
        assert FoodPrice.objects.get().price == 1_200_000
        assert FoodPrice.objects.get().container_price == 180_000
        assert FoodPrice.objects.get().total_price == 1_380_000

    def prepare_categories(self):
        iranian = MenuCategory.objects.get(slug='iranian')
        iranian.name = 'ایرانی'
        iranian.save(update_fields=['name'])

        foreign = MenuCategory.objects.create(
            name='فرنگی',
            slug='foreign',
            sort_order=2,
        )

        return iranian, foreign

    def prepare_food(self):
        return Food.objects.create(
            name='Test food',
            price=100000,
            container_price=10000,
        )

    def import_workbook(
        self,
        rows,
        *,
        side_rows=(),
        drink_rows=(),
        actor=None,
        dry_run=False,
    ):
        path = self.tmp_path / 'integration.xlsx'

        _save_menu_workbook(
            path,
            rows=rows,
            side_rows=side_rows,
            drink_rows=drink_rows,
        )

        call_command(
            'import_monthly_menu',
            path,
            actor=actor or self.actor.username,
            dry_run=dry_run,
        )

    def assert_empty_import(self):
        assert Menu.objects.count() == 0
        assert PricingPeriod.objects.count() == 0
        assert FoodPrice.objects.count() == 0
        assert PricingAuditLog.objects.count() == 0

    def test_import_accepts_persian_name_and_slug(self):
        iranian, foreign = self.prepare_categories()
        self.prepare_food()

        self.import_workbook(
            [
                ['1405/10/01', 'ایرانی', 'Test food', 150000, 10000, 0],
                ['1405/10/02', 'foreign', 'Test food', 150000, 10000, 0],
            ]
        )

        assert Menu.objects.count() == 2

        assert set(Menu.objects.values_list('category_id', flat=True)) == {iranian.pk, foreign.pk}

        assert FoodPrice.objects.count() == 1

    def test_import_normalizes_category_names_and_slugs(self):
        iranian, _ = self.prepare_categories()
        self.prepare_food()

        self.import_workbook(
            [
                ['1405/10/01', '  ايراني  ', 'Test food', 150000, 10000, 0],
                ['1405/10/02', ' IRANIAN ', 'Test food', 150000, 10000, 0],
            ]
        )

        assert Menu.objects.count() == 2

        assert set(Menu.objects.values_list('category_id', flat=True)) == {iranian.pk}

    def test_import_accepts_multiple_categories_on_same_day(self):
        iranian, foreign = self.prepare_categories()
        self.prepare_food()

        self.import_workbook(
            [
                ['1405/10/01', 'ایرانی', 'Test food', 150000, 10000, 0],
                ['1405/10/01', 'فرنگی', 'Test food', 150000, 10000, 0],
            ]
        )

        assert Menu.objects.count() == 2

        assert set(Menu.objects.values_list('category_id', flat=True)) == {iranian.pk, foreign.pk}

        assert FoodPrice.objects.count() == 1

    def test_import_rejects_duplicate_category_aliases(self):
        self.prepare_categories()
        self.prepare_food()

        with self.assertRaisesRegex(
            CommandError,
            'duplicate menu date and category',
        ):
            self.import_workbook(
                [
                    ['1405/10/01', 'ایرانی', 'Test food', 150000, 10000, 0],
                    ['1405/10/01', 'iranian', 'Test food', 150000, 10000, 0],
                ]
            )

        self.assert_empty_import()

    def test_import_rejects_unknown_category(self):
        self.prepare_food()

        with self.assertRaisesRegex(
            CommandError,
            'unknown menu category',
        ):
            self.import_workbook(
                [
                    ['1405/10/01', 'unknown', 'Test food', 150000, 10000, 0],
                ]
            )

        self.assert_empty_import()

    def test_import_rejects_inactive_category(self):
        iranian, _ = self.prepare_categories()
        self.prepare_food()

        iranian.is_active = False
        iranian.save(update_fields=['is_active'])

        with self.assertRaisesRegex(
            CommandError,
            'inactive menu category',
        ):
            self.import_workbook(
                [
                    ['1405/10/01', 'iranian', 'Test food', 150000, 10000, 0],
                ]
            )

        self.assert_empty_import()

    def test_import_rejects_ambiguous_category(self):
        self.prepare_categories()
        self.prepare_food()

        MenuCategory.objects.create(
            name='iranian',
            slug='ambiguous-category',
            sort_order=3,
        )

        with self.assertRaisesRegex(
            CommandError,
            'ambiguous menu category',
        ):
            self.import_workbook(
                [
                    ['1405/10/01', 'iranian', 'Test food', 150000, 10000, 0],
                ]
            )

        self.assert_empty_import()

    def test_import_rejects_multiple_jalali_months(self):
        self.prepare_food()

        with self.assertRaisesRegex(
            CommandError,
            'exactly one Jalali month',
        ):
            self.import_workbook(
                [
                    ['1405/09/30', 'iranian', 'Test food', 150000, 10000, 0],
                    ['1405/10/01', 'iranian', 'Test food', 150000, 10000, 0],
                ]
            )

        self.assert_empty_import()

    def test_import_rejects_conflicting_food_price_across_categories(self):
        self.prepare_categories()
        self.prepare_food()

        with self.assertRaisesRegex(
            CommandError,
            'conflicting monthly price',
        ):
            self.import_workbook(
                [
                    ['1405/10/01', 'ایرانی', 'Test food', 150000, 10000, 0],
                    ['1405/10/01', 'فرنگی', 'Test food', 180000, 10000, 0],
                ]
            )

        self.assert_empty_import()

    def test_import_preserves_prices_of_previous_month(self):
        from food.models import Drink, DrinkPrice, Side, SidePrice

        food = self.prepare_food()

        side = Side.objects.create(
            name='Test side',
            price=10000,
        )

        drink = Drink.objects.create(
            name='Test drink',
            price=5000,
        )

        self.import_workbook(
            [
                ['1405/09/30', 'iranian', 'Test food', 150000, 10000, 0],
            ],
            side_rows=[['Test side', 20000]],
            drink_rows=[['Test drink', 10000]],
        )

        azar = PricingPeriod.objects.get(
            jalali_year=1405,
            jalali_month=9,
        )

        MonthlyPricingService.lock_period(
            period_id=azar.pk,
            actor=self.actor,
        )

        azar.refresh_from_db()
        before = MonthlyPricingService.snapshot(azar)

        before_audit = PricingAuditLog.objects.filter(
            period=azar,
        ).count()

        self.import_workbook(
            [
                ['1405/10/01', 'iranian', 'Test food', 180000, 15000, 0],
            ],
            side_rows=[['Test side', 25000]],
            drink_rows=[['Test drink', 12000]],
        )

        dey = PricingPeriod.objects.get(
            jalali_year=1405,
            jalali_month=10,
        )

        azar.refresh_from_db()

        assert MonthlyPricingService.snapshot(azar) == before

        assert (
            PricingAuditLog.objects.filter(
                period=azar,
            ).count()
            == before_audit
        )

        assert (
            FoodPrice.objects.get(
                period=azar,
                food=food,
            ).total_price
            == 160000
        )

        assert (
            FoodPrice.objects.get(
                period=dey,
                food=food,
            ).total_price
            == 195000
        )

        assert (
            SidePrice.objects.get(
                period=azar,
                side=side,
            ).price
            == 20000
        )

        assert (
            SidePrice.objects.get(
                period=dey,
                side=side,
            ).price
            == 25000
        )

        assert (
            DrinkPrice.objects.get(
                period=azar,
                drink=drink,
            ).price
            == 10000
        )

        assert (
            DrinkPrice.objects.get(
                period=dey,
                drink=drink,
            ).price
            == 12000
        )

        assert azar.is_locked
        assert not dey.is_locked

        food.refresh_from_db()
        side.refresh_from_db()
        drink.refresh_from_db()

        assert food.price == 100000
        assert food.container_price == 10000
        assert side.price == 10000
        assert drink.price == 5000

    def test_import_is_noop_for_identical_locked_period(self):
        self.prepare_food()

        rows = [
            ['1405/10/01', 'iranian', 'Test food', 150000, 10000, 0],
        ]

        self.import_workbook(rows)

        period = PricingPeriod.objects.get()

        MonthlyPricingService.lock_period(
            period_id=period.pk,
            actor=self.actor,
        )

        period.refresh_from_db()

        before = MonthlyPricingService.snapshot(period)
        before_audit = PricingAuditLog.objects.count()

        price = FoodPrice.objects.get()
        modified_at = price.datetime_modified

        self.import_workbook(rows)

        period.refresh_from_db()
        price.refresh_from_db()

        assert Menu.objects.count() == 1
        assert MonthlyPricingService.snapshot(period) == before
        assert PricingAuditLog.objects.count() == before_audit
        assert price.datetime_modified == modified_at

    def test_import_rejects_new_menu_in_locked_period(self):
        self.prepare_food()

        self.import_workbook(
            [
                ['1405/10/01', 'iranian', 'Test food', 150000, 10000, 0],
            ]
        )

        period = PricingPeriod.objects.get()

        MonthlyPricingService.lock_period(
            period_id=period.pk,
            actor=self.actor,
        )

        before_audit = PricingAuditLog.objects.count()

        with self.assertRaisesRegex(
            CommandError,
            'Cannot import new menus into a locked pricing period',
        ):
            self.import_workbook(
                [
                    ['1405/10/02', 'iranian', 'Test food', 150000, 10000, 0],
                ]
            )

        assert Menu.objects.count() == 1
        assert FoodPrice.objects.count() == 1
        assert PricingAuditLog.objects.count() == before_audit

    def test_import_rejects_unauthorized_actor(self):
        self.prepare_food()

        employee = get_user_model().objects.create_user(
            username='unauthorized-import-user',
            password='test-password',
            must_change_password=False,
        )

        with self.assertRaises(CommandError):
            self.import_workbook(
                [
                    ['1405/10/01', 'iranian', 'Test food', 150000, 10000, 0],
                ],
                actor=employee.username,
                side_rows=[['New side', 10000]],
                drink_rows=[['New drink', 5000]],
            )

        self.assert_empty_import()

    def test_dry_run_rolls_back_new_catalog_and_monthly_prices(self):
        from food.models import Drink, DrinkPrice, Side, SidePrice

        self.prepare_food()

        self.import_workbook(
            [
                ['1405/10/01', 'iranian', 'Test food', 150000, 10000, 0],
            ],
            side_rows=[['New side', 20000]],
            drink_rows=[['New drink', 10000]],
            dry_run=True,
        )

        self.assert_empty_import()

        assert not Side.objects.filter(name='New side').exists()
        assert not Drink.objects.filter(name='New drink').exists()
        assert SidePrice.objects.count() == 0
        assert DrinkPrice.objects.count() == 0

    def prepare_import_actor(self, *permissions):
        from django.contrib.auth.models import Group, Permission

        actor = get_user_model().objects.create_user(
            username='delegated-excel-operator',
            password='test-password',
            must_change_password=False,
        )

        codes = {
            'manage_monthly_pricing',
            *permissions,
        }

        queryset = Permission.objects.filter(
            content_type__app_label='food',
            codename__in=codes,
        )

        self.assertEqual(
            set(queryset.values_list('codename', flat=True)),
            codes,
        )

        group = Group.objects.create(
            name='Delegated Excel operators',
        )

        group.permissions.set(queryset)
        actor.groups.add(group)

        self.assertFalse(actor.is_superuser)
        self.assertFalse(actor.is_staff)

        return actor

    def assert_no_import_artifacts(self):
        from food.models import DrinkPrice, SidePrice

        self.assert_empty_import()

        assert SidePrice.objects.count() == 0
        assert DrinkPrice.objects.count() == 0

    def test_import_requires_permission_to_create_side(self):
        from food.models import Side

        self.prepare_food()

        actor = self.prepare_import_actor(
            'add_menu',
            'add_drink',
        )

        with self.assertRaisesRegex(
            CommandError,
            'food.add_side',
        ):
            self.import_workbook(
                [
                    ['1405/10/01', 'iranian', 'Test food', 150000, 10000, 0],
                ],
                actor=actor.username,
                side_rows=[['New side', 20000]],
            )

        self.assert_no_import_artifacts()

        assert not Side.objects.filter(
            name='New side',
        ).exists()

    def test_import_requires_permission_to_create_drink(self):
        from food.models import Drink, Side

        self.prepare_food()

        actor = self.prepare_import_actor(
            'add_menu',
            'add_side',
        )

        with self.assertRaisesRegex(
            CommandError,
            'food.add_drink',
        ):
            self.import_workbook(
                [
                    ['1405/10/01', 'iranian', 'Test food', 150000, 10000, 0],
                ],
                actor=actor.username,
                side_rows=[['New side', 20000]],
                drink_rows=[['New drink', 10000]],
            )

        self.assert_no_import_artifacts()

        assert not Side.objects.filter(
            name='New side',
        ).exists()

        assert not Drink.objects.filter(
            name='New drink',
        ).exists()

    def test_import_requires_permission_to_create_menu(self):
        from food.models import Drink, Side

        self.prepare_food()

        actor = self.prepare_import_actor(
            'add_side',
            'add_drink',
        )

        with self.assertRaisesRegex(
            CommandError,
            'food.add_menu',
        ):
            self.import_workbook(
                [
                    ['1405/10/01', 'iranian', 'Test food', 150000, 10000, 0],
                ],
                actor=actor.username,
                side_rows=[['New side', 20000]],
                drink_rows=[['New drink', 10000]],
            )

        self.assert_no_import_artifacts()

        assert not Side.objects.filter(
            name='New side',
        ).exists()

        assert not Drink.objects.filter(
            name='New drink',
        ).exists()

    def test_import_existing_catalog_needs_no_catalog_create_permission(self):
        from food.models import Drink, DrinkPrice, Side, SidePrice

        self.prepare_food()

        side = Side.objects.create(
            name='Existing side',
            price=10000,
        )

        drink = Drink.objects.create(
            name='Existing drink',
            price=5000,
        )

        actor = self.prepare_import_actor('add_menu')

        self.assertFalse(actor.has_perm('food.add_side'))
        self.assertFalse(actor.has_perm('food.add_drink'))

        self.import_workbook(
            [
                ['1405/10/01', 'iranian', 'Test food', 150000, 10000, 0],
            ],
            actor=actor.username,
            side_rows=[['Existing side', 20000]],
            drink_rows=[['Existing drink', 12000]],
        )

        assert Menu.objects.count() == 1
        assert PricingPeriod.objects.count() == 1
        assert FoodPrice.objects.count() == 1

        assert SidePrice.objects.get(side=side).price == 20000
        assert DrinkPrice.objects.get(drink=drink).price == 12000

        side.refresh_from_db()
        drink.refresh_from_db()

        assert side.price == 10000
        assert drink.price == 5000

    def test_import_accepts_delegated_operator_with_all_permissions(self):
        from food.models import Drink, DrinkPrice, Side, SidePrice

        self.prepare_food()

        actor = self.prepare_import_actor(
            'add_menu',
            'add_side',
            'add_drink',
        )

        self.import_workbook(
            [
                ['1405/10/01', 'iranian', 'Test food', 150000, 10000, 0],
            ],
            actor=actor.username,
            side_rows=[['New side', 20000]],
            drink_rows=[['New drink', 10000]],
        )

        period = PricingPeriod.objects.get()

        assert not period.is_locked
        assert Menu.objects.count() == 1
        assert FoodPrice.objects.get().total_price == 160000

        side = Side.objects.get(name='New side')
        drink = Drink.objects.get(name='New drink')

        assert (
            SidePrice.objects.get(
                period=period,
                side=side,
            ).price
            == 20000
        )

        assert (
            DrinkPrice.objects.get(
                period=period,
                drink=drink,
            ).price
            == 10000
        )

        assert (
            PricingAuditLog.objects.filter(
                period=period,
            ).count()
            == 2
        )

        assert (
            not PricingAuditLog.objects.filter(
                period=period,
            )
            .exclude(actor=actor)
            .exists()
        )

    def test_identical_reimport_needs_no_create_permissions(self):
        self.prepare_food()

        rows = [
            ['1405/10/01', 'iranian', 'Test food', 150000, 10000, 0],
        ]

        side_rows = [['New side', 20000]]
        drink_rows = [['New drink', 10000]]

        self.import_workbook(
            rows,
            side_rows=side_rows,
            drink_rows=drink_rows,
        )

        period = PricingPeriod.objects.get()

        before = MonthlyPricingService.snapshot(period)
        before_audit = PricingAuditLog.objects.count()

        actor = self.prepare_import_actor()

        for permission in (
            'food.add_menu',
            'food.add_side',
            'food.add_drink',
        ):
            self.assertFalse(actor.has_perm(permission))

        self.import_workbook(
            rows,
            actor=actor.username,
            side_rows=side_rows,
            drink_rows=drink_rows,
        )

        period.refresh_from_db()

        assert Menu.objects.count() == 1
        assert MonthlyPricingService.snapshot(period) == before
        assert PricingAuditLog.objects.count() == before_audit

    def prepare_real_menu_categories(self):
        first = MenuCategory.objects.get(slug='iranian')
        first.name = 'غذای اول'
        first.save(update_fields=['name'])

        second = MenuCategory.objects.create(
            name='غذای دوم',
            slug='second-food',
            sort_order=2,
        )

        return first, second

    def test_import_creates_missing_food_and_connects_menu(self):
        first, _ = self.prepare_real_menu_categories()

        self.import_workbook(
            [
                ['1405/10/01', 'غذای اول', 'New food', 150000, 10000, 20000],
            ]
        )

        food = Food.objects.get(name='New food')
        menu = Menu.objects.get()
        price = FoodPrice.objects.get()

        assert food.price == 150000
        assert food.container_price == 20000
        assert food.total_price == 170000
        assert not food.image

        assert menu.food_id == food.pk
        assert menu.category_id == first.pk
        assert menu.food_price == 170000

        assert price.food_id == food.pk
        assert price.price == 150000
        assert price.container_price == 20000
        assert price.total_price == 170000
        assert not price.period.is_locked

    def test_import_creates_all_three_catalog_product_types(self):
        from food.models import Drink, DrinkPrice, Side, SidePrice

        self.prepare_real_menu_categories()

        actor = self.prepare_import_actor(
            'add_food',
            'add_menu',
            'add_side',
            'add_drink',
        )

        self.import_workbook(
            [
                ['1405/10/01', 'غذای اول', 'New food', 150000, 10000, 0],
            ],
            actor=actor.username,
            side_rows=[['New side', 20000]],
            drink_rows=[['New drink', 10000]],
        )

        food = Food.objects.get(name='New food')
        side = Side.objects.get(name='New side')
        drink = Drink.objects.get(name='New drink')
        period = PricingPeriod.objects.get()

        assert Menu.objects.get().food_id == food.pk
        assert FoodPrice.objects.get(period=period, food=food).total_price == 160000
        assert SidePrice.objects.get(period=period, side=side).price == 20000
        assert DrinkPrice.objects.get(period=period, drink=drink).price == 10000

        assert not food.image
        assert not side.image
        assert not drink.image

        assert not PricingAuditLog.objects.exclude(actor=actor).exists()

    def test_import_reuses_same_food_across_dates_and_categories(self):
        first, second = self.prepare_real_menu_categories()

        self.import_workbook(
            [
                ['1405/10/01', 'غذای اول', 'Shared food', 150000, 10000, 0],
                ['1405/10/01', 'غذای دوم', 'Shared food', 150000, 10000, 0],
                ['1405/10/02', 'second-food', 'Shared food', 150000, 10000, 0],
                ['1405/10/03', 'غذای اول', 'Shared food', 150000, 10000, 0],
            ]
        )

        food = Food.objects.get(name='Shared food')

        assert Food.objects.count() == 1
        assert FoodPrice.objects.count() == 1
        assert Menu.objects.count() == 4

        assert set(Menu.objects.values_list('food_id', flat=True)) == {food.pk}

        assert set(Menu.objects.values_list('category_id', flat=True)) == {first.pk, second.pk}

    def test_auto_catalog_reimport_is_idempotent(self):
        from food.models import Drink, DrinkPrice, Side, SidePrice

        self.prepare_real_menu_categories()

        rows = [
            ['1405/10/01', 'غذای اول', 'New food', 150000, 10000, 0],
        ]

        side_rows = [['New side', 20000]]
        drink_rows = [['New drink', 10000]]

        self.import_workbook(
            rows,
            side_rows=side_rows,
            drink_rows=drink_rows,
        )

        period = PricingPeriod.objects.get()
        before = MonthlyPricingService.snapshot(period)
        before_audit = PricingAuditLog.objects.count()

        food_id = Food.objects.get(name='New food').pk
        menu_id = Menu.objects.get().pk

        actor = self.prepare_import_actor()

        self.import_workbook(
            rows,
            actor=actor.username,
            side_rows=side_rows,
            drink_rows=drink_rows,
        )

        period.refresh_from_db()

        assert Food.objects.get(name='New food').pk == food_id
        assert Menu.objects.get().pk == menu_id
        assert Food.objects.count() == 1
        assert Side.objects.filter(name='New side').count() == 1
        assert Drink.objects.filter(name='New drink').count() == 1
        assert FoodPrice.objects.count() == 1
        assert SidePrice.objects.count() == 1
        assert DrinkPrice.objects.count() == 1
        assert MonthlyPricingService.snapshot(period) == before
        assert PricingAuditLog.objects.count() == before_audit

    def test_import_requires_permission_to_create_food(self):
        from food.models import Drink, Side

        self.prepare_real_menu_categories()

        actor = self.prepare_import_actor(
            'add_menu',
            'add_side',
            'add_drink',
        )

        with self.assertRaisesRegex(CommandError, 'food.add_food'):
            self.import_workbook(
                [
                    ['1405/10/01', 'غذای اول', 'New food', 150000, 10000, 0],
                ],
                actor=actor.username,
                side_rows=[['New side', 20000]],
                drink_rows=[['New drink', 10000]],
            )

        self.assert_no_import_artifacts()

        assert not Food.objects.filter(name='New food').exists()
        assert not Side.objects.filter(name='New side').exists()
        assert not Drink.objects.filter(name='New drink').exists()

    def test_import_rejects_ambiguous_catalog_products(self):
        self.prepare_real_menu_categories()

        for price in (100000, 120000):
            Food.objects.create(
                name='Duplicate food',
                price=price,
                container_price=10000,
            )

        with self.assertRaisesRegex(
            CommandError,
            'Ambiguous catalog product',
        ):
            self.import_workbook(
                [
                    ['1405/10/01', 'غذای اول', 'Duplicate food', 150000, 10000, 0],
                ]
            )

        self.assert_no_import_artifacts()

        assert Food.objects.filter(name='Duplicate food').count() == 2

    def test_import_rolls_back_new_products_on_monthly_price_conflict(self):
        from food.models import Drink, Side

        self.prepare_real_menu_categories()

        self.import_workbook(
            [
                ['1405/10/01', 'غذای اول', 'Existing food', 150000, 10000, 0],
            ]
        )

        period = PricingPeriod.objects.get()
        before = MonthlyPricingService.snapshot(period)
        before_audit = PricingAuditLog.objects.count()

        with self.assertRaisesRegex(
            CommandError,
            'Conflicting monthly price',
        ):
            self.import_workbook(
                [
                    ['1405/10/02', 'غذای اول', 'Existing food', 180000, 10000, 0],
                    ['1405/10/02', 'غذای دوم', 'New food', 200000, 10000, 0],
                ],
                side_rows=[['New side', 20000]],
                drink_rows=[['New drink', 10000]],
            )

        period.refresh_from_db()

        assert Menu.objects.count() == 1
        assert Food.objects.count() == 1
        assert not Food.objects.filter(name='New food').exists()
        assert not Side.objects.filter(name='New side').exists()
        assert not Drink.objects.filter(name='New drink').exists()
        assert MonthlyPricingService.snapshot(period) == before
        assert PricingAuditLog.objects.count() == before_audit

    def test_dry_run_rolls_back_all_three_new_product_types(self):
        from food.models import Drink, Side

        self.prepare_real_menu_categories()

        self.import_workbook(
            [
                ['1405/10/01', 'غذای اول', 'New food', 150000, 10000, 0],
                ['1405/10/01', 'غذای دوم', 'Another food', 180000, 10000, 0],
            ],
            side_rows=[['New side', 20000]],
            drink_rows=[['New drink', 10000]],
            dry_run=True,
        )

        self.assert_no_import_artifacts()

        assert not Food.objects.filter(
            name__in=['New food', 'Another food'],
        ).exists()

        assert not Side.objects.filter(name='New side').exists()
        assert not Drink.objects.filter(name='New drink').exists()


class MonthlyMenuExcelAPITests(TestCase):
    base_url = '/api/v1/monthly-pricing'

    def setUp(self):
        from rest_framework.test import APIClient

        self.client = APIClient()

        self.actor = get_user_model().objects.create_user(
            username='excel-api-admin',
            password='test-password',
            is_superuser=True,
            is_staff=True,
            must_change_password=False,
        )

        self.client.force_authenticate(user=self.actor)

        MenuCategory.objects.create(
            name='Test category',
            slug='iranian',
            sort_order=1,
        )

        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)

        self.path = Path(folder.name) / 'monthly-menu.xlsx'

        _save_menu_workbook(
            self.path,
            rows=[
                [
                    '2099-01-02',
                    'iranian',
                    'Test food',
                    120000,
                    10000,
                    20000,
                ],
            ],
            side_rows=[['Test side', 15000]],
            drink_rows=[['Test drink', 10000]],
        )

    def upload(self, action, **data):
        from django.core.files.uploadedfile import SimpleUploadedFile

        uploaded = SimpleUploadedFile(
            self.path.name,
            self.path.read_bytes(),
            content_type=('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'),
        )

        return self.client.post(
            f'{self.base_url}/{action}',
            {'file': uploaded, **data},
            format='multipart',
        )

    def preview(self):
        response = self.upload('import-preview')

        self.assertEqual(
            response.status_code,
            200,
            response.data,
        )

        return response.data

    def commit(self, preview):
        return self.upload(
            'import',
            sha256=preview['sha256'],
            preview_token=preview['preview_token'],
        )

    def assert_no_import(self):
        from food.models import Drink, DrinkPrice, Side, SidePrice

        for model in (
            Food,
            Side,
            Drink,
            Menu,
            PricingPeriod,
            FoodPrice,
            SidePrice,
            DrinkPrice,
            PricingAuditLog,
        ):
            self.assertFalse(
                model.objects.exists(),
                model.__name__,
            )

    def test_api_download_template(self):
        from io import BytesIO

        from openpyxl import load_workbook

        response = self.client.get(
            f'{self.base_url}/template',
        )

        self.assertEqual(response.status_code, 200)

        self.assertIn(
            'sample_monthly_menu.xlsx',
            response['Content-Disposition'],
        )

        workbook = load_workbook(
            BytesIO(b''.join(response.streaming_content)),
            read_only=True,
        )

        try:
            self.assertEqual(
                set(workbook.sheetnames),
                {'Foods', 'Sides', 'Drinks'},
            )
        finally:
            workbook.close()

    def test_api_preview_rolls_back_everything(self):
        result = self.preview()

        self.assertTrue(result['dry_run'])
        self.assertTrue(result['preview_token'])
        self.assertEqual(len(result['sha256']), 64)
        self.assertEqual(result['menus_created'], 1)
        self.assertEqual(result['foods'], 1)
        self.assertEqual(result['sides'], 1)
        self.assertEqual(result['drinks'], 1)

        self.assert_no_import()

    def test_api_commit_imports_monthly_prices(self):
        from food.models import DrinkPrice, SidePrice

        response = self.commit(self.preview())

        self.assertEqual(
            response.status_code,
            200,
            response.data,
        )

        self.assertFalse(response.data['dry_run'])
        self.assertEqual(Menu.objects.count(), 1)
        self.assertEqual(FoodPrice.objects.get().total_price, 140000)
        self.assertEqual(SidePrice.objects.get().price, 15000)
        self.assertEqual(DrinkPrice.objects.get().price, 10000)
        self.assertFalse(PricingPeriod.objects.get().is_locked)

    def test_api_commit_without_preview_token(self):
        from hashlib import sha256

        response = self.upload(
            'import',
            sha256=sha256(self.path.read_bytes()).hexdigest(),
        )

        self.assertEqual(response.status_code, 400)
        self.assert_no_import()

    def test_api_commit_rejects_tampered_token(self):
        preview = self.preview()

        preview['preview_token'] += 'invalid'

        response = self.commit(preview)

        self.assertEqual(response.status_code, 400)
        self.assert_no_import()

    def test_api_commit_rejects_expired_token(self):

        from unittest.mock import patch

        with patch(
            'django.core.signing.time.time',
            return_value=1000000,
        ):
            preview = self.preview()

        with patch(
            'django.core.signing.time.time',
            return_value=1000901,
        ):
            response = self.commit(preview)

        self.assertEqual(response.status_code, 400)
        self.assert_no_import()

    def test_api_commit_rejects_another_actor_token(self):
        preview = self.preview()

        other = get_user_model().objects.create_user(
            username='another-excel-admin',
            password='test-password',
            is_superuser=True,
            is_staff=True,
            must_change_password=False,
        )

        self.client.force_authenticate(user=other)

        response = self.commit(preview)

        self.assertEqual(response.status_code, 400)
        self.assert_no_import()

    def test_api_commit_rejects_changed_file(self):
        preview = self.preview()

        _save_menu_workbook(
            self.path,
            rows=[
                [
                    '2099-01-02',
                    'iranian',
                    'Test food',
                    999999,
                    10000,
                    20000,
                ],
            ],
        )

        response = self.commit(preview)

        self.assertEqual(response.status_code, 400)
        self.assert_no_import()

    def test_api_rejects_unauthorized_user(self):
        employee = get_user_model().objects.create_user(
            username='excel-api-employee',
            password='test-password',
            must_change_password=False,
        )

        self.client.force_authenticate(user=employee)

        response = self.client.get(
            f'{self.base_url}/template',
        )

        self.assertEqual(response.status_code, 403)

        for action in ('import-preview', 'import'):
            response = self.upload(action)
            self.assertEqual(response.status_code, 403)

        self.assert_no_import()

    def test_api_rejects_invalid_xlsx(self):
        self.path.write_bytes(b'Not an Excel workbook')

        response = self.upload('import-preview')

        self.assertEqual(response.status_code, 400)
        self.assert_no_import()

    def test_api_rejects_extra_columns(self):
        _save_menu_workbook(
            self.path,
            rows=[
                [
                    '2099-01-02',
                    'iranian',
                    'Test food',
                    120000,
                    10000,
                    20000,
                    'Unexpected column',
                ],
            ],
        )

        response = self.upload('import-preview')

        self.assertEqual(response.status_code, 400)
        self.assert_no_import()

    def test_api_rejects_excessive_rows(self):
        _save_menu_workbook(
            self.path,
            rows=[
                [
                    '2099-01-02',
                    'iranian',
                    'Test food',
                    120000,
                    10000,
                    20000,
                ],
            ]
            * 1001,
        )

        response = self.upload('import-preview')

        self.assertEqual(response.status_code, 400)
        self.assert_no_import()

    def test_api_identical_import_is_idempotent(self):
        first = self.commit(self.preview())

        self.assertEqual(first.status_code, 200, first.data)

        audit_count = PricingAuditLog.objects.count()

        second = self.commit(self.preview())

        self.assertEqual(second.status_code, 200, second.data)
        self.assertEqual(second.data['menus_created'], 0)
        self.assertEqual(second.data['menus_unchanged'], 1)
        self.assertEqual(Menu.objects.count(), 1)
        self.assertEqual(FoodPrice.objects.count(), 1)
        self.assertEqual(
            PricingAuditLog.objects.count(),
            audit_count,
        )

    def test_api_reports_all_price_conflicts_with_excel_locations(self):
        from food.models import Drink, Side

        first = self.commit(self.preview())
        self.assertEqual(first.status_code, 200, first.data)

        period = PricingPeriod.objects.get()
        food = Food.objects.get(name='Test food')
        side = Side.objects.get(name='Test side')
        drink = Drink.objects.get(name='Test drink')

        before = MonthlyPricingService.snapshot(period)
        audit_count = PricingAuditLog.objects.count()

        _save_menu_workbook(
            self.path,
            rows=[
                ['2099-01-02', 'iranian', 'Test food', 130000, 25000, 0],
                ['2099-01-03', 'iranian', 'Test food', 130000, 25000, 0],
                ['2099-01-04', 'iranian', 'New food', 160000, 10000, 0],
            ],
            side_rows=[
                ['Test side', 18000],
                ['New side', 20000],
            ],
            drink_rows=[
                ['Test drink', 8000],
                ['New drink', 12000],
            ],
        )

        response = self.upload('import-preview')

        self.assertEqual(response.status_code, 400, response.data)

        payload = response.json()

        self.assertEqual(payload['code'], 'monthly_price_conflict')
        self.assertEqual(payload['jalali_year'], period.jalali_year)
        self.assertEqual(payload['jalali_month'], period.jalali_month)

        self.assertEqual(len(payload['conflicts']), 4)

        actual = {(row['kind'], row['product_id'], row['field']): row for row in payload['conflicts']}

        expected = (
            ('foods', food.pk, 'price', 'Test food', 'Foods', [2, 3], 120000, 130000),
            ('foods', food.pk, 'container_price', 'Test food', 'Foods', [2, 3], 20000, 25000),
            ('sides', side.pk, 'price', 'Test side', 'Sides', [2], 15000, 18000),
            ('drinks', drink.pk, 'price', 'Test drink', 'Drinks', [2], 10000, 8000),
        )

        for kind, pk, field, name, sheet, rows, old, new in expected:
            with self.subTest(kind=kind, field=field):
                self.assertEqual(
                    actual[(kind, pk, field)],
                    {
                        'kind': kind,
                        'product_id': pk,
                        'field': field,
                        'product_name': name,
                        'sheet': sheet,
                        'rows': rows,
                        'existing_price': old,
                        'uploaded_price': new,
                        'difference': new - old,
                    },
                )

                for field_name in (
                    'existing_price',
                    'uploaded_price',
                    'difference',
                ):
                    self.assertIs(
                        type(actual[(kind, pk, field)][field_name]),
                        int,
                    )

        period.refresh_from_db()

        self.assertEqual(MonthlyPricingService.snapshot(period), before)
        self.assertEqual(PricingAuditLog.objects.count(), audit_count)

        self.assertEqual(Menu.objects.count(), 1)
        self.assertEqual(Food.objects.count(), 1)
        self.assertEqual(Side.objects.count(), 1)
        self.assertEqual(Drink.objects.count(), 1)

        self.assertIn('no-store', response['Cache-Control'])

    def test_api_commit_revalidates_prices_changed_after_preview(self):
        from food.models import Drink, Side

        preview = self.preview()
        self.assert_no_import()

        import jdatetime

        jalali = jdatetime.date.fromgregorian(
            date=date(2099, 1, 2),
        )

        food = Food.objects.create(
            name='Test food',
            price=100000,
            container_price=10000,
        )

        period = MonthlyPricingService.create_period(
            year=jalali.year,
            month=jalali.month,
            actor=self.actor,
        )

        MonthlyPricingService.set_prices(
            period_id=period.pk,
            actor=self.actor,
            foods=[
                {
                    'food_id': food.pk,
                    'price': 180000,
                    'container_price': 20000,
                }
            ],
        )

        before = MonthlyPricingService.snapshot(period)
        audit_count = PricingAuditLog.objects.count()

        response = self.commit(preview)

        self.assertEqual(response.status_code, 400, response.data)

        payload = response.json()

        self.assertEqual(payload['code'], 'monthly_price_conflict')

        self.assertEqual(
            payload['conflicts'],
            [
                {
                    'kind': 'foods',
                    'product_id': food.pk,
                    'field': 'price',
                    'product_name': food.name,
                    'sheet': 'Foods',
                    'rows': [2],
                    'existing_price': 180000,
                    'uploaded_price': 120000,
                    'difference': -60000,
                }
            ],
        )

        period.refresh_from_db()
        food.refresh_from_db()

        self.assertEqual(MonthlyPricingService.snapshot(period), before)
        self.assertEqual(PricingAuditLog.objects.count(), audit_count)

        self.assertEqual(food.price, 100000)
        self.assertEqual(food.container_price, 10000)

        self.assertFalse(Menu.objects.exists())
        self.assertFalse(Side.objects.exists())
        self.assertFalse(Drink.objects.exists())

    def test_api_rejects_zip_without_required_workbook_entries(self):
        from zipfile import ZipFile

        with ZipFile(self.path, 'w') as archive:
            archive.writestr('unexpected.txt', 'Invalid workbook')

        response = self.upload('import-preview')

        self.assertEqual(response.status_code, 400)
        self.assertIn('file', response.data)
        self.assert_no_import()

    def test_hr_food_can_import_monthly_menu_workbook(self):
        from django.contrib.auth.models import Group

        actor = get_user_model().objects.create_user(
            username='hr-food-excel-operator',
            password='test-password',
            must_change_password=False,
        )

        actor.groups.add(Group.objects.get(name='hrFood'))

        self.assertFalse(actor.is_superuser)
        self.client.force_authenticate(user=actor)

        response = self.client.get(
            f'{self.base_url}/template',
        )

        self.assertEqual(response.status_code, 200)

        preview = self.preview()
        self.assert_no_import()

        response = self.commit(preview)

        self.assertEqual(
            response.status_code,
            200,
            response.data,
        )

        self.assertEqual(Menu.objects.count(), 1)
        self.assertEqual(FoodPrice.objects.count(), 1)
        self.assertFalse(PricingPeriod.objects.get().is_locked)

        self.assertTrue(PricingAuditLog.objects.filter(actor=actor).exists())

    def test_hr_food_can_lock_but_cannot_unlock_period(self):
        from django.contrib.auth.models import Group

        actor = get_user_model().objects.create_user(
            username='hr-food-lock-operator',
            password='test-password',
            must_change_password=False,
        )

        actor.groups.add(Group.objects.get(name='hrFood'))
        self.client.force_authenticate(user=actor)

        response = self.commit(self.preview())
        self.assertEqual(response.status_code, 200, response.data)

        period = PricingPeriod.objects.get()

        response = self.client.get(
            f'{self.base_url}/{period.pk}',
        )
        self.assertEqual(response.status_code, 200)

        response = self.client.post(
            f'{self.base_url}/{period.pk}/lock',
            {},
            format='json',
        )
        self.assertEqual(response.status_code, 200, response.data)

        period.refresh_from_db()
        self.assertTrue(period.is_locked)

        response = self.client.post(
            f'{self.base_url}/{period.pk}/unlock',
            {'reason': 'Permission regression test'},
            format='json',
        )
        self.assertEqual(response.status_code, 403)

        period.refresh_from_db()
        self.assertTrue(period.is_locked)
