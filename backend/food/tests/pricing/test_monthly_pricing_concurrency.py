from rest_framework.exceptions import ValidationError

from django.contrib.auth import get_user_model
from django.db import IntegrityError, connection, connections, transaction
from django.test import TransactionTestCase

from concurrent.futures import ThreadPoolExecutor
from queue import Queue
from time import monotonic, sleep

from food.models import (
    Food,
    FoodPrice,
    PricingAuditLog,
    PricingPeriod,
    Side,
    SidePrice,
)
from food.services.monthly_pricing import MonthlyPricingService


class MonthlyPricingConcurrencyTests(TransactionTestCase):
    def setUp(self):
        self.actor = get_user_model().objects.create_user(
            username='pricing-concurrency-admin',
            password='test-password',
            is_superuser=True,
            is_staff=True,
            must_change_password=False,
        )

        self.food = Food.objects.create(
            name='Concurrency food',
            price=150000,
            container_price=10000,
        )

        self.side = Side.objects.create(
            name='Concurrency side',
            price=15000,
        )

        self.period = MonthlyPricingService.create_period(
            year=1405,
            month=9,
            actor=self.actor,
        )

        MonthlyPricingService.set_prices(
            period_id=self.period.pk,
            actor=self.actor,
            foods=[
                {
                    'food_id': self.food.pk,
                    'price': 150000,
                    'container_price': 10000,
                },
            ],
        )

    @staticmethod
    def backend_pid():
        with connection.cursor() as cursor:
            cursor.execute('SELECT pg_backend_pid()')
            return cursor.fetchone()[0]

    def wait_for_blocking(self, worker_pid, blocker_pid):
        deadline = monotonic() + 5

        while monotonic() < deadline:
            with connection.cursor() as cursor:
                cursor.execute(
                    'SELECT pg_blocking_pids(%s)',
                    [worker_pid],
                )
                blockers = cursor.fetchone()[0]

            if blocker_pid in blockers:
                return

            sleep(0.02)

        self.fail('Expected PostgreSQL transaction blocking was not observed.')

    @staticmethod
    def worker(operation, ready):
        try:
            with transaction.atomic():
                with connection.cursor() as cursor:
                    cursor.execute("SET LOCAL lock_timeout = '10s'")
                    cursor.execute("SET LOCAL statement_timeout = '15s'")
                    cursor.execute('SELECT pg_backend_pid()')
                    ready.put(cursor.fetchone()[0])

                return operation()
        finally:
            connections.close_all()

    def lock_period(self):
        actor = get_user_model().objects.get(pk=self.actor.pk)

        return MonthlyPricingService.lock_period(
            period_id=self.period.pk,
            actor=actor,
        )

    def update_price(self, price):
        actor = get_user_model().objects.get(pk=self.actor.pk)

        return MonthlyPricingService.set_prices(
            period_id=self.period.pk,
            actor=actor,
            foods=[
                {
                    'food_id': self.food.pk,
                    'price': price,
                    'container_price': 10000,
                },
            ],
        )

    def test_price_update_waits_for_lock_and_is_rejected(self):
        ready = Queue()

        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                blocker_pid = self.backend_pid()

                self.lock_period()

                future = pool.submit(
                    self.worker,
                    lambda: self.update_price(250000),
                    ready,
                )

                worker_pid = ready.get(timeout=5)

                self.wait_for_blocking(
                    worker_pid,
                    blocker_pid,
                )

                self.assertFalse(future.done())

            with self.assertRaises(ValidationError):
                future.result(timeout=15)

        self.period.refresh_from_db()

        self.assertTrue(self.period.is_locked)

        self.assertEqual(
            FoodPrice.objects.get(period=self.period).total_price,
            160000,
        )

    def test_lock_waits_for_price_update_and_records_latest_price(self):
        ready = Queue()

        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                blocker_pid = self.backend_pid()

                self.update_price(200000)

                future = pool.submit(
                    self.worker,
                    self.lock_period,
                    ready,
                )

                worker_pid = ready.get(timeout=5)

                self.wait_for_blocking(
                    worker_pid,
                    blocker_pid,
                )

                self.assertFalse(future.done())

            future.result(timeout=15)

        self.period.refresh_from_db()

        self.assertTrue(self.period.is_locked)

        self.assertEqual(
            FoodPrice.objects.get(period=self.period).total_price,
            210000,
        )

        audit = PricingAuditLog.objects.get(
            period=self.period,
            action=PricingAuditLog.Action.LOCK,
        )

        self.assertEqual(
            audit.after['foods'][0]['price'],
            200000,
        )

    def test_direct_insert_waits_for_lock_and_is_rejected(self):
        ready = Queue()

        def insert_price():
            return SidePrice.objects.create(
                period_id=self.period.pk,
                side_id=self.side.pk,
                price=20000,
            )

        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                blocker_pid = self.backend_pid()

                self.lock_period()

                future = pool.submit(
                    self.worker,
                    insert_price,
                    ready,
                )

                worker_pid = ready.get(timeout=5)

                self.wait_for_blocking(
                    worker_pid,
                    blocker_pid,
                )

                self.assertFalse(future.done())

            with self.assertRaises(IntegrityError) as caught:
                future.result(timeout=15)

        self.assertEqual(
            caught.exception.__cause__.sqlstate,
            '23514',
        )

        self.assertFalse(
            SidePrice.objects.filter(
                period=self.period,
            ).exists(),
        )

    def test_concurrent_locks_create_only_one_audit_record(self):
        ready = Queue()

        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                blocker_pid = self.backend_pid()

                self.lock_period()

                future = pool.submit(
                    self.worker,
                    self.lock_period,
                    ready,
                )

                worker_pid = ready.get(timeout=5)

                self.wait_for_blocking(
                    worker_pid,
                    blocker_pid,
                )

                self.assertFalse(future.done())

            future.result(timeout=15)

        self.assertEqual(
            PricingAuditLog.objects.filter(
                period=self.period,
                action=PricingAuditLog.Action.LOCK,
            ).count(),
            1,
        )

        self.assertTrue(
            PricingPeriod.objects.get(pk=self.period.pk).is_locked,
        )

    def prepare_reservation_race(self):
        from datetime import UTC, date, datetime
        from unittest.mock import patch

        from core.models import Building
        from food.models import Menu, MenuCategory

        clock = patch(
            'food.services.deadlines._local_now',
            return_value=datetime(
                2026,
                12,
                1,
                8,
                tzinfo=UTC,
            ),
        )
        clock.start()
        self.addCleanup(clock.stop)

        self.employee = get_user_model().objects.create_user(
            username='pricing-race-employee',
            password='test-password',
            must_change_password=False,
        )

        self.building = Building.objects.create(
            number='07',
            is_active=True,
        )

        self.category = MenuCategory.objects.create(
            name='Pricing race category',
            slug='pricing-race-category',
        )

        self.menu = Menu.objects.create(
            date=date(2026, 12, 21),
            food=self.food,
            category=self.category,
        )

        self.lock_period()
        self.period.refresh_from_db()

    def create_service_reservation(
        self,
        employee_id=None,
        menu_ids=None,
    ):
        from core.models import Building
        from food.models import Menu
        from food.services.reservations import ReservationService

        employee = get_user_model().objects.get(
            pk=employee_id or self.employee.pk,
        )

        building = Building.objects.get(
            pk=self.building.pk,
        )

        if menu_ids is None:
            menu_ids = [self.menu.pk]

        menus = Menu.objects.in_bulk(menu_ids)

        reservations = ReservationService.create(
            employee,
            [
                {
                    'menu': menus[menu_id],
                    'building': building,
                }
                for menu_id in menu_ids
            ],
            cutoff_hour=10,
        )

        return [reservation.pk for reservation in reservations]

    def unlock_service_period(self):
        actor = get_user_model().objects.get(
            pk=self.actor.pk,
        )

        MonthlyPricingService.unlock_period(
            period_id=self.period.pk,
            actor=actor,
            reason='Concurrent reservation test',
        )

        return True

    def run_service_race(
        self,
        first,
        second,
        *,
        rollback_first=False,
        reject_second=False,
    ):
        ready = Queue()

        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                blocker_pid = self.backend_pid()

                first_result = first()

                future = pool.submit(
                    self.worker,
                    second,
                    ready,
                )

                worker_pid = ready.get(timeout=5)

                self.assertNotEqual(
                    worker_pid,
                    blocker_pid,
                )

                self.wait_for_blocking(
                    worker_pid,
                    blocker_pid,
                )

                self.assertFalse(future.done())

                if rollback_first:
                    transaction.set_rollback(True)

            if reject_second:
                with self.assertRaises(ValidationError) as caught:
                    future.result(timeout=20)

                second_result = caught.exception

            else:
                second_result = future.result(timeout=20)

        return first_result, second_result

    def assert_committed_reservation(
        self,
        reservation_id,
        expected_price=160000,
    ):
        from food.models import Reservation

        reservation = Reservation.objects.get(
            pk=reservation_id,
        )

        self.assertEqual(
            reservation.status,
            Reservation.Status.RESERVED,
        )

        self.assertEqual(
            reservation.items.count(),
            1,
        )

        item = reservation.current_item

        self.assertTrue(item.is_current)
        self.assertTrue(item.is_sealed)
        self.assertFalse(item.is_cancelled)
        self.assertEqual(item.food_price, expected_price)
        self.assertEqual(item.total_price, expected_price)

    def test_service_reservation_commit_blocks_unlock(self):
        from food.models import Reservation

        self.prepare_reservation_race()

        reservation_ids, error = self.run_service_race(
            self.create_service_reservation,
            self.unlock_service_period,
            reject_second=True,
        )

        self.assertIsInstance(error, ValidationError)

        self.period.refresh_from_db()

        self.assertTrue(self.period.is_locked)
        self.assertEqual(Reservation.objects.count(), 1)

        self.assert_committed_reservation(
            reservation_ids[0],
        )

    def test_service_reservation_rollback_allows_unlock(self):
        from food.models import Reservation, ReservationItem

        self.prepare_reservation_race()

        _, result = self.run_service_race(
            self.create_service_reservation,
            self.unlock_service_period,
            rollback_first=True,
        )

        self.assertTrue(result)

        self.period.refresh_from_db()

        self.assertFalse(self.period.is_locked)
        self.assertIsNone(self.period.locked_at)
        self.assertIsNone(self.period.locked_by_id)

        self.assertFalse(Reservation.objects.exists())
        self.assertFalse(ReservationItem.objects.exists())

    def test_service_reservation_rejected_after_unlock_commit(self):
        from food.models import Reservation, ReservationItem

        self.prepare_reservation_race()

        _, error = self.run_service_race(
            self.unlock_service_period,
            self.create_service_reservation,
            reject_second=True,
        )

        self.assertIn('menu', error.detail)
        self.assertIn('قفل نشده', str(error))

        self.period.refresh_from_db()

        self.assertFalse(self.period.is_locked)
        self.assertFalse(Reservation.objects.exists())
        self.assertFalse(ReservationItem.objects.exists())

    def test_service_reservation_succeeds_after_unlock_rollback(self):
        from food.models import Reservation

        self.prepare_reservation_race()

        _, reservation_ids = self.run_service_race(
            self.unlock_service_period,
            self.create_service_reservation,
            rollback_first=True,
        )

        self.period.refresh_from_db()

        self.assertTrue(self.period.is_locked)
        self.assertIsNotNone(self.period.locked_at)

        self.assertEqual(
            self.period.locked_by_id,
            self.actor.pk,
        )

        self.assertEqual(Reservation.objects.count(), 1)

        self.assert_committed_reservation(
            reservation_ids[0],
        )

    def test_reverse_monthly_batch_order_preserves_prices(self):
        from datetime import date

        from food.models import Menu, Reservation

        self.prepare_reservation_race()

        next_employee = get_user_model().objects.create_user(
            username='second-pricing-race-employee',
            password='test-password',
            must_change_password=False,
        )

        next_menu = Menu.objects.create(
            date=date(2026, 12, 22),
            food=self.food,
            category=self.category,
        )

        next_period = MonthlyPricingService.create_period(
            year=1405,
            month=10,
            actor=self.actor,
        )

        MonthlyPricingService.set_prices(
            period_id=next_period.pk,
            actor=self.actor,
            foods=[
                {
                    'food_id': self.food.pk,
                    'price': 180000,
                    'container_price': 15000,
                },
            ],
        )

        MonthlyPricingService.lock_period(
            period_id=next_period.pk,
            actor=self.actor,
        )

        first_ids, second_ids = self.run_service_race(
            lambda: self.create_service_reservation(
                self.employee.pk,
                [self.menu.pk, next_menu.pk],
            ),
            lambda: self.create_service_reservation(
                next_employee.pk,
                [next_menu.pk, self.menu.pk],
            ),
        )

        self.assertEqual(len(first_ids), 2)
        self.assertEqual(len(second_ids), 2)
        self.assertEqual(Reservation.objects.count(), 4)

        self.assertEqual(
            len(set(first_ids + second_ids)),
            4,
        )

        expected = {
            self.menu.pk: 160000,
            next_menu.pk: 195000,
        }

        for reservation in Reservation.objects.all():
            self.assert_committed_reservation(
                reservation.pk,
                expected[reservation.menu_id],
            )

        self.period.refresh_from_db()
        next_period.refresh_from_db()

        self.assertTrue(self.period.is_locked)
        self.assertTrue(next_period.is_locked)

    def test_concurrent_duplicate_reservation_is_rejected(self):
        from food.models import Reservation, ReservationItem

        self.prepare_reservation_race()

        reservation_ids, error = self.run_service_race(
            self.create_service_reservation,
            self.create_service_reservation,
            reject_second=True,
        )

        self.assertIn('menu', error.detail)
        self.assertIn('قبلاً رزرو', str(error))

        self.assertEqual(Reservation.objects.count(), 1)
        self.assertEqual(ReservationItem.objects.count(), 1)

        self.assert_committed_reservation(
            reservation_ids[0],
        )

    def prepare_excel_race(self):
        from pathlib import Path
        from tempfile import TemporaryDirectory

        from food.models import MenuCategory

        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.excel_path = Path(directory.name)

        self.excel_category = MenuCategory.objects.create(
            name='غذای اول',
            slug='excel-first-food',
        )

    def create_excel_workbook(
        self,
        filename,
        *,
        menu_date='1405/09/20',
        food_name='Excel race food',
        price=180000,
        side_name='Excel race side',
        drink_name='Excel race drink',
    ):
        from openpyxl import Workbook

        path = self.excel_path / filename

        workbook = Workbook()

        foods = workbook.active
        foods.title = 'Foods'
        foods.append(
            [
                'date',
                'category',
                'name',
                'price_toman',
                'container_price_toman',
                'special_container_price_toman',
            ]
        )
        foods.append(
            [
                menu_date,
                self.excel_category.slug,
                food_name,
                price,
                10000,
                0,
            ]
        )

        sides = workbook.create_sheet('Sides')
        sides.append(['name', 'price_toman'])
        sides.append([side_name, 20000])

        drinks = workbook.create_sheet('Drinks')
        drinks.append(['name', 'price_toman'])
        drinks.append([drink_name, 10000])

        workbook.save(path)
        workbook.close()

        return path

    def execute_excel_import(self, path):
        from food.excel.imports.menus import import_monthly_menu

        actor = get_user_model().objects.get(pk=self.actor.pk)

        return import_monthly_menu(path, actor=actor)

    def run_excel_race(
        self,
        first,
        second,
        *,
        rollback_first=False,
        reject_second=False,
    ):
        from food.excel.imports.menus import MenuWorkbookValidationError

        ready = Queue()

        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                blocker_pid = self.backend_pid()

                first_result = first()

                future = pool.submit(
                    self.worker,
                    second,
                    ready,
                )

                worker_pid = ready.get(timeout=5)

                self.assertNotEqual(
                    worker_pid,
                    blocker_pid,
                )

                self.wait_for_blocking(
                    worker_pid,
                    blocker_pid,
                )

                self.assertFalse(future.done())

                if rollback_first:
                    transaction.set_rollback(True)

            if reject_second:
                with self.assertRaises(MenuWorkbookValidationError) as caught:
                    future.result(timeout=20)

                second_result = caught.exception
            else:
                second_result = future.result(timeout=20)

        return first_result, second_result

    def assert_excel_catalog(
        self,
        *,
        expected_menus=1,
        expected_food_prices=1,
        expected_import_audits=1,
    ):
        from food.models import Drink, DrinkPrice, Menu, Side, SidePrice

        food = Food.objects.get(name='Excel race food')
        side = Side.objects.get(name='Excel race side')
        drink = Drink.objects.get(name='Excel race drink')

        self.assertEqual(
            Menu.objects.filter(food=food).count(),
            expected_menus,
        )

        self.assertEqual(
            FoodPrice.objects.filter(food=food).count(),
            expected_food_prices,
        )

        self.assertEqual(
            SidePrice.objects.filter(side=side).count(),
            expected_food_prices,
        )

        self.assertEqual(
            DrinkPrice.objects.filter(drink=drink).count(),
            expected_food_prices,
        )

        self.assertEqual(
            PricingAuditLog.objects.filter(
                action=PricingAuditLog.Action.IMPORT,
            ).count(),
            expected_import_audits,
        )

        return food

    def test_concurrent_identical_excel_imports_create_products_once(self):
        self.prepare_excel_race()

        path = self.create_excel_workbook('identical.xlsx')

        first, second = self.run_excel_race(
            lambda: self.execute_excel_import(path),
            lambda: self.execute_excel_import(path),
        )

        for key in ('foods', 'sides', 'drinks', 'menus_created'):
            self.assertEqual(first[key], 1)
            self.assertEqual(second[key], 0)

        self.assertEqual(second['menus_unchanged'], 1)

        self.assert_excel_catalog()

    def test_concurrent_conflicting_excel_prices_reject_second_import(self):
        self.prepare_excel_race()

        first_path = self.create_excel_workbook(
            'first.xlsx',
            price=180000,
        )

        second_path = self.create_excel_workbook(
            'second.xlsx',
            price=220000,
        )

        _, error = self.run_excel_race(
            lambda: self.execute_excel_import(first_path),
            lambda: self.execute_excel_import(second_path),
            reject_second=True,
        )

        self.assertIn('Conflicting monthly price', str(error))

        food = self.assert_excel_catalog()

        self.assertEqual(food.price, 180000)

        self.assertEqual(
            FoodPrice.objects.get(
                period=self.period,
                food=food,
            ).total_price,
            190000,
        )

    def test_period_lock_waits_for_excel_import(self):
        self.prepare_excel_race()

        path = self.create_excel_workbook('before-lock.xlsx')

        self.run_excel_race(
            lambda: self.execute_excel_import(path),
            self.lock_period,
        )

        self.period.refresh_from_db()

        self.assertTrue(self.period.is_locked)

        food = self.assert_excel_catalog()

        audit = PricingAuditLog.objects.get(
            period=self.period,
            action=PricingAuditLog.Action.LOCK,
        )

        prices = {row['food_id']: row for row in audit.after['foods']}

        self.assertEqual(
            prices[food.pk]['price'],
            180000,
        )

        self.assertEqual(
            prices[food.pk]['container_price'],
            10000,
        )

    def test_excel_import_waits_for_lock_and_rolls_back_new_products(self):
        from food.models import Drink, DrinkPrice, Menu, Side

        self.prepare_excel_race()

        path = self.create_excel_workbook('after-lock.xlsx')

        _, error = self.run_excel_race(
            self.lock_period,
            lambda: self.execute_excel_import(path),
            reject_second=True,
        )

        self.assertIsNotNone(error)

        self.period.refresh_from_db()

        self.assertTrue(self.period.is_locked)

        self.assertFalse(
            Food.objects.filter(name='Excel race food').exists(),
        )

        self.assertFalse(
            Side.objects.filter(name='Excel race side').exists(),
        )

        self.assertFalse(
            Drink.objects.filter(name='Excel race drink').exists(),
        )

        self.assertFalse(Menu.objects.exists())
        self.assertFalse(SidePrice.objects.exists())
        self.assertFalse(DrinkPrice.objects.exists())

        self.assertEqual(
            FoodPrice.objects.filter(period=self.period).count(),
            1,
        )

        self.assertFalse(
            PricingAuditLog.objects.filter(
                action=PricingAuditLog.Action.IMPORT,
            ).exists(),
        )

    def test_concurrent_excel_imports_preserve_monthly_price_isolation(self):
        self.prepare_excel_race()

        first_path = self.create_excel_workbook(
            'azar.xlsx',
            menu_date='1405/09/20',
            price=180000,
        )

        second_path = self.create_excel_workbook(
            'dey.xlsx',
            menu_date='1405/10/01',
            price=220000,
        )

        first, second = self.run_excel_race(
            lambda: self.execute_excel_import(first_path),
            lambda: self.execute_excel_import(second_path),
        )

        self.assertEqual(first['foods'], 1)
        self.assertEqual(second['foods'], 0)

        food = self.assert_excel_catalog(
            expected_menus=2,
            expected_food_prices=2,
            expected_import_audits=2,
        )

        prices = dict(
            FoodPrice.objects.filter(food=food).values_list(
                'period__jalali_month',
                'total_price',
            )
        )

        self.assertEqual(
            prices,
            {
                9: 190000,
                10: 230000,
            },
        )

        self.assertEqual(food.price, 180000)

    def test_rolled_back_excel_import_allows_second_import_to_create_products(self):
        self.prepare_excel_race()

        first_path = self.create_excel_workbook(
            'rollback.xlsx',
            price=180000,
        )

        second_path = self.create_excel_workbook(
            'commit.xlsx',
            price=220000,
        )

        _, second = self.run_excel_race(
            lambda: self.execute_excel_import(first_path),
            lambda: self.execute_excel_import(second_path),
            rollback_first=True,
        )

        for key in ('foods', 'sides', 'drinks', 'menus_created'):
            self.assertEqual(second[key], 1)

        food = self.assert_excel_catalog()

        self.assertEqual(food.price, 220000)

        self.assertEqual(
            FoodPrice.objects.get(
                period=self.period,
                food=food,
            ).total_price,
            230000,
        )
