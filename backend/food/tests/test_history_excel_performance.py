from rest_framework.test import APIClient

from django.test import TestCase, override_settings
from django.urls import reverse

from datetime import date
from io import BytesIO
from unittest.mock import patch

from openpyxl import load_workbook

from core.models import Building, CustomUser
from food.excel.exports import history
from food.models import (
    Drink,
    Food,
    Menu,
    MenuCategory,
    Reservation,
    ReservationDrinkItem,
    ReservationItem,
    ReservationSideItem,
    Side,
)
from food.selectors.reservations import user_reservations
from food.services import revise_reservation
from food.tests import prepare_monthly_prices

DAY = date(2099, 1, 5)


class HistoryExcelPerformanceTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.owner = CustomUser.objects.create_user(
            username='history-excel-owner',
        )
        cls.other = CustomUser.objects.create_user(
            username='history-excel-other',
        )
        cls.empty_user = CustomUser.objects.create_user(
            username='history-excel-empty',
        )
        cls.building = Building.objects.create(number='2101')

        profile = cls.owner.profile
        profile.building = cls.building
        profile.save(update_fields=('building',))

        cls.food = Food.objects.create(
            name='Excel food',
            price=100000,
            container_price=10000,
        )
        cls.side = Side.objects.create(
            name='Excel side',
            price=20000,
        )
        cls.drink = Drink.objects.create(
            name='Excel drink',
            price=10000,
        )

        cls.menus = []

        for index in range(10):
            category = MenuCategory.objects.create(
                name=f'Excel category {index}',
                slug=f'excel-performance-{index}',
            )

            cls.menus.append(
                Menu.objects.create(
                    date=DAY,
                    category=category,
                    food=cls.food,
                )
            )

        prepare_monthly_prices(cls.menus[0])

    def setUp(self):
        self.client = APIClient()
        self.client.force_authenticate(user=self.owner)

    def make_revision(self, reservation, quantity):
        item = ReservationItem.objects.create(
            reservation=reservation,
            building=self.building,
            building_number_snapshot=self.building.number,
            food_price=110000,
            food_quantity=quantity,
            is_sealed=False,
        )

        ReservationSideItem.objects.create(
            reservation_item=item,
            side=self.side,
            quantity=2,
            unit_price=20000,
        )

        ReservationDrinkItem.objects.create(
            reservation_item=item,
            drink=self.drink,
            quantity=1,
            unit_price=10000,
        )

        item.is_sealed = True
        item.save(update_fields=('is_sealed',))

        return item

    def make_reservation(self, menu, user=None):
        reservation = Reservation.objects.create(
            user=user or self.owner,
            menu=menu,
        )

        previous = self.make_revision(reservation, 1)
        previous.is_current = False
        previous.save(
            update_fields=('is_current', 'datetime_modified'),
        )

        self.make_revision(reservation, 2)

        return reservation

    def get_export(self):
        return self.client.get(
            reverse('reservation-history-export'),
        )

    def workbook_values(self, response):
        self.assertEqual(response.status_code, 200)

        workbook = load_workbook(
            BytesIO(response.content),
            data_only=True,
        )

        try:
            return {sheet.title: list(sheet.values) for sheet in workbook.worksheets}
        finally:
            workbook.close()

    def assert_scaling(self, expected_queries):
        self.make_reservation(self.menus[0])

        with self.assertNumQueries(expected_queries):
            first = self.get_export()
            self.assertEqual(first.status_code, 200)
            self.assertTrue(first.content)

        for menu in self.menus[1:]:
            self.make_reservation(menu)

        with self.assertNumQueries(expected_queries):
            second = self.get_export()
            self.assertEqual(second.status_code, 200)
            self.assertTrue(second.content)

        values = self.workbook_values(second)
        summary = values['خلاصه ماهانه'][1]

        self.assertEqual(summary[1], 10)
        self.assertEqual(summary[2], 0)
        self.assertEqual(summary[3], 20)
        self.assertEqual(summary[8], 2700000)

    @override_settings(MONTHLY_SUBSIDY_ENABLED=False)
    def test_export_query_scaling_without_subsidy(self):
        self.assert_scaling(5)

    @override_settings(MONTHLY_SUBSIDY_ENABLED=True)
    def test_export_query_scaling_with_subsidy(self):
        self.assert_scaling(7)

    def test_loaded_revisions_require_no_queries_when_exported(self):
        for menu in self.menus:
            self.make_reservation(menu)

        reservations = history._get_reservations(
            user_reservations(self.owner),
        )

        workbook, _, details, versions = history._create_workbook()

        try:
            with self.assertNumQueries(0):
                result = history._write_reservations(
                    reservations,
                    details,
                    versions,
                )

            self.assertEqual(
                sum(row['total'] for row in result.values()),
                2700000,
            )
        finally:
            workbook.close()

    def test_workbook_matches_original_loading(self):
        for menu in self.menus:
            self.make_reservation(menu)

        queryset = user_reservations(self.owner)

        expected_total = sum(reservation.total_price for reservation in queryset)

        def original_loading(queryset):
            return list(
                queryset.select_related('menu__food')
                .prefetch_related(
                    'items__side',
                    'items__drink',
                    'items__side_items__side',
                    'items__drink_items__drink',
                )
                .order_by('-menu__date', '-pk')
            )

        for enabled in (False, True):
            with (
                self.subTest(enabled=enabled),
                override_settings(
                    MONTHLY_SUBSIDY_ENABLED=enabled,
                ),
            ):
                with patch.object(
                    history,
                    '_get_reservations',
                    side_effect=original_loading,
                ):
                    original = self.get_export()

                optimized = self.get_export()

                before = self.workbook_values(original)
                after = self.workbook_values(optimized)

                self.assertEqual(before, after)
                self.assertEqual(
                    original['Content-Disposition'],
                    optimized['Content-Disposition'],
                )

                self.assertEqual(
                    after['خلاصه ماهانه'][1][8],
                    expected_total,
                )

    def test_cancelled_and_historical_revisions_are_preserved(self):
        reservation = self.make_reservation(self.menus[0])

        revise_reservation(
            reservation,
            {},
            cancelled=True,
            cutoff_hour=10,
        )

        result = self.workbook_values(self.get_export())

        summary = result['خلاصه ماهانه'][1]

        self.assertEqual(summary[1], 0)
        self.assertEqual(summary[2], 1)
        self.assertEqual(summary[8], 0)

        versions = result['تاریخچه ویرایش‌ها'][1:]  # noqa: RUF001

        self.assertEqual(
            len({row[2] for row in versions}),
            3,
        )

    def test_export_preserves_user_scope(self):
        own = self.make_reservation(self.menus[0])

        other = self.make_reservation(
            self.menus[0],
            user=self.other,
        )

        result = self.workbook_values(self.get_export())

        ids = {row[1] for row in result['جزئیات رزروها'][1:]}

        self.assertEqual(ids, {own.pk})
        self.assertNotIn(other.pk, ids)

    @override_settings(MONTHLY_SUBSIDY_ENABLED=False)
    def test_history_conditional_name_columns(self):
        self.make_reservation(self.menus[0])

        with self.assertNumQueries(5):
            response = self.get_export()

        baseline = self.workbook_values(response)

        cases = (
            ('', ''),
            ('Ali', ''),
            ('', 'Ahmadi'),
            ('Ali', 'Ahmadi'),
            ('   ', '  '),
            ('=1+1', '@TEST'),
        )

        for first_name, last_name in cases:
            with self.subTest(
                first_name=first_name,
                last_name=last_name,
            ):
                CustomUser.objects.filter(
                    pk=self.owner.pk,
                ).update(
                    first_name=first_name,
                    last_name=last_name,
                )

                with self.assertNumQueries(5):
                    response = self.get_export()

                self.assertEqual(response.status_code, 200)

                workbook = load_workbook(
                    BytesIO(response.content),
                    data_only=False,
                )

                try:
                    show_names = bool(first_name.strip() or last_name.strip())

                    self.assertEqual(
                        workbook.sheetnames,
                        list(baseline),
                    )

                    for sheet in workbook.worksheets:
                        old_rows = baseline[sheet.title]
                        rows = list(sheet.values)
                        width = len(old_rows[0])

                        self.assertEqual(
                            len(rows),
                            len(old_rows),
                        )

                        self.assertEqual(
                            [row[:width] for row in rows],
                            old_rows,
                        )

                        if not show_names:
                            self.assertEqual(
                                sheet.max_column,
                                width,
                            )
                            continue

                        self.assertEqual(
                            sheet.max_column,
                            width + 2,
                        )

                        self.assertEqual(
                            rows[0][-2:],
                            ('نام', 'نام خانوادگی'),
                        )

                        expected_first = "'=1+1" if first_name == '=1+1' else first_name or None

                        expected_last = "'@TEST" if last_name == '@TEST' else last_name or None

                        for row in rows[1:]:
                            self.assertEqual(
                                row[-2:],
                                (
                                    expected_first,
                                    expected_last,
                                ),
                            )

                        for row in sheet.iter_rows(
                            min_row=2,
                            min_col=width + 1,
                            max_col=width + 2,
                        ):
                            for cell in row:
                                self.assertNotEqual(
                                    cell.data_type,
                                    'f',
                                )
                finally:
                    workbook.close()
