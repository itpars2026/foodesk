"""Regression tests for the monthly subsidy sheet in the daily Excel export."""

from django.contrib.auth.models import Group
from django.test import TestCase, override_settings

from datetime import timedelta
from io import BytesIO
from unittest.mock import patch

import jdatetime
from openpyxl import load_workbook

from core.models import CustomUser, MonthlySubsidyPreference, Profile
from core.roles import EMPLOYEE_ROLE, HR_FOOD_ROLE, VIEWER_ROLE
from core.services.subsidies import subsidy_deadline
from food.excel.exports.daily import export_daily_excel
from food.models import Food, Menu, MenuCategory, Reservation, ReservationItem
from food.tests import prepare_monthly_prices


@override_settings(
    MONTHLY_SUBSIDY_CUTOFF_DAY=20,
    MONTHLY_SUBSIDY_ENABLED=True,
)
class DailySubsidyExcelTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        category = MenuCategory.objects.create(
            name='ایرانی',
            slug='iranian',
            sort_order=1,
        )
        food = Food.objects.create(
            name='Test Food',
            price=100_000,
            container_price=10_000,
        )

        cls.employees = {}
        for number in ('0002', '0010', '0020'):
            user = CustomUser.objects.create_user(
                username=number,
                password='Test-Password-2026!',
            )
            profile, _ = Profile.objects.get_or_create(user=user)
            cls.employees[number] = (user, profile)

        az_day = jdatetime.date(1405, 9, 5).togregorian()
        dey_day = jdatetime.date(1405, 10, 5).togregorian()

        def reserve(number, day):
            menu = Menu.objects.create(
                category=category,
                date=day,
                food=food,
            )
            prepare_monthly_prices(menu)
            reservation = Reservation.objects.create(
                user=cls.employees[number][0],
                menu=menu,
            )
            ReservationItem.objects.create(
                reservation=reservation,
                food_price=110_000,
                food_quantity=1,
            )

        reserve('0010', az_day)
        reserve('0002', dey_day)

        MonthlySubsidyPreference.objects.create(
            profile=cls.employees['0002'][1],
            jalali_year=1405,
            jalali_month=10,
            receive_subsidy=False,
        )
        MonthlySubsidyPreference.objects.create(
            profile=cls.employees['0010'][1],
            jalali_year=1405,
            jalali_month=9,
            receive_subsidy=False,
        )

    def export_at(self, now):
        start = jdatetime.date(1405, 10, 1).togregorian()
        end = jdatetime.date(1405, 10, 25).togregorian()

        with patch('common.datetime.timezone.now', return_value=now):
            response = export_daily_excel(start, end)

        return load_workbook(BytesIO(response.content))

    @override_settings(MONTHLY_SUBSIDY_ENABLED=False)
    def test_disabled_flag_hides_subsidy_sheet_and_preserves_data(self):
        before = MonthlySubsidyPreference.objects.count()

        now = subsidy_deadline(1405, 10) + timedelta(seconds=1)
        workbook = self.export_at(now)

        self.assertEqual(
            workbook.sheetnames,
            ['جزئیات رزرو', 'سفارش', 'تحویل ساختمان‌ها'],  # noqa: RUF001
        )
        self.assertEqual(
            MonthlySubsidyPreference.objects.count(),
            before,
        )
        self.assertIn('جزئیات رزرو', workbook.sheetnames)
        self.assertIn('سفارش', workbook.sheetnames)
        self.assertIn('تحویل ساختمان‌ها', workbook.sheetnames)  # noqa: RUF001

        workbook.close()

    def test_all_historical_months_include_empty_months(self):
        MonthlySubsidyPreference.objects.create(
            profile=self.employees['0020'][1],
            jalali_year=1405,
            jalali_month=7,
            receive_subsidy=False,
        )

        now = subsidy_deadline(1405, 10) + timedelta(seconds=1)
        workbook = self.export_at(now)

        rows = list(workbook['وضعیت سوبسید'].values)[1:]

        months = list(dict.fromkeys(row[1] for row in rows))
        self.assertEqual(
            months,
            ['1405/10', '1405/09', '1405/08', '1405/07'],
        )

        self.assertEqual(len(rows), 12)

        empty_month_rows = [row for row in rows if row[1] == '1405/08']
        self.assertEqual(len(empty_month_rows), 3)
        self.assertTrue(all(row[2] == 'بدون سفارش' for row in empty_month_rows))

        self.assertIn(
            ('0020', '1405/07', 'بدون سفارش'),
            rows,
        )

        workbook.close()

    def test_locked_months_show_all_employees_newest_first(self):
        now = subsidy_deadline(1405, 10) + timedelta(seconds=1)
        workbook = self.export_at(now)

        self.assertEqual(
            workbook.sheetnames,
            ['جزئیات رزرو', 'سفارش', 'تحویل ساختمان‌ها', 'وضعیت سوبسید'],  # noqa: RUF001
        )

        sheet = workbook['وضعیت سوبسید']
        self.assertEqual(
            list(sheet.values),
            [
                ('کد پرسنلی', 'ماه شمسی', 'وضعیت سوبسید'),
                ('0002', '1405/10', 'پرداخت آزاد'),
                ('0010', '1405/10', 'بدون سفارش'),
                ('0020', '1405/10', 'بدون سفارش'),
                ('0002', '1405/09', 'بدون سفارش'),
                ('0010', '1405/09', 'پرداخت آزاد'),
                ('0020', '1405/09', 'بدون سفارش'),
            ],
        )

        self.assertEqual(sheet['A2'].data_type, 's')
        self.assertEqual(sheet['B2'].data_type, 's')
        self.assertEqual(
            workbook['جزئیات رزرو']['C2'].data_type,
            's',
        )

        workbook.close()

    def test_current_month_is_hidden_before_cutoff(self):
        now = subsidy_deadline(1405, 10) - timedelta(seconds=1)
        workbook = self.export_at(now)

        rows = list(workbook['وضعیت سوبسید'].values)

        self.assertEqual(len(rows), 4)
        self.assertEqual(
            {row[1] for row in rows[1:]},
            {'1405/09'},
        )

        workbook.close()

    def test_current_month_appears_at_exact_cutoff(self):
        now = subsidy_deadline(1405, 10)
        workbook = self.export_at(now)

        rows = list(workbook['وضعیت سوبسید'].values)

        self.assertEqual(len(rows), 7)
        self.assertEqual(rows[1][1], '1405/10')
        self.assertEqual(rows[4][1], '1405/09')

        workbook.close()

    def subsidy_rows(self):
        now = subsidy_deadline(1405, 10) + timedelta(seconds=1)
        workbook = self.export_at(now)

        try:
            return list(workbook['وضعیت سوبسید'].values)[1:]
        finally:
            workbook.close()

    def assign_roles(self, number, *roles):
        user = self.employees[number][0]

        user.groups.set(
            Group.objects.filter(name__in=roles),
        )

    def test_viewer_without_orders_is_excluded(self):
        self.assign_roles('0020', VIEWER_ROLE)

        rows = self.subsidy_rows()

        self.assertNotIn('0020', {row[0] for row in rows})
        self.assertEqual(len(rows), 4)

    def test_employee_viewer_without_orders_is_included(self):
        self.assign_roles(
            '0020',
            EMPLOYEE_ROLE,
            VIEWER_ROLE,
        )

        rows = self.subsidy_rows()

        self.assertIn(
            ('0020', '1405/10', 'بدون سفارش'),
            rows,
        )
        self.assertIn(
            ('0020', '1405/09', 'بدون سفارش'),
            rows,
        )

    def test_viewer_historical_order_is_preserved(self):
        self.assign_roles('0010', VIEWER_ROLE)

        rows = self.subsidy_rows()

        self.assertIn(
            ('0010', '1405/09', 'پرداخت آزاد'),
            rows,
        )
        self.assertNotIn(
            ('0010', '1405/10', 'بدون سفارش'),
            rows,
        )

        self.assertEqual(
            [row for row in rows if row[0] == '0010'],
            [('0010', '1405/09', 'پرداخت آزاد')],
        )

    def test_inactive_employee_historical_order_is_preserved(self):
        self.assign_roles('0010', EMPLOYEE_ROLE)

        user = self.employees['0010'][0]
        user.is_active = False
        user.save(update_fields=['is_active'])

        rows = self.subsidy_rows()

        self.assertEqual(
            [row for row in rows if row[0] == '0010'],
            [('0010', '1405/09', 'پرداخت آزاد')],
        )

    def test_inactive_employee_without_orders_is_excluded(self):
        self.assign_roles('0020', EMPLOYEE_ROLE)

        user = self.employees['0020'][0]
        user.is_active = False
        user.save(update_fields=['is_active'])

        rows = self.subsidy_rows()

        self.assertNotIn('0020', {row[0] for row in rows})

    def test_hr_viewer_without_orders_is_included(self):
        self.assign_roles(
            '0020',
            HR_FOOD_ROLE,
            VIEWER_ROLE,
        )

        rows = self.subsidy_rows()

        self.assertIn(
            ('0020', '1405/10', 'بدون سفارش'),
            rows,
        )

    def test_viewer_preference_without_order_does_not_extend_report(self):
        self.assign_roles('0020', VIEWER_ROLE)

        MonthlySubsidyPreference.objects.create(
            profile=self.employees['0020'][1],
            jalali_year=1405,
            jalali_month=7,
            receive_subsidy=False,
        )

        rows = self.subsidy_rows()

        self.assertEqual(
            {row[1] for row in rows},
            {'1405/09', '1405/10'},
        )

        self.assertNotIn('0020', {row[0] for row in rows})

    def test_export_preserves_financial_and_subsidy_data(self):
        self.assign_roles('0010', VIEWER_ROLE)

        user = self.employees['0002'][0]
        user.is_active = False
        user.save(update_fields=['is_active'])

        reservations_before = list(
            Reservation.objects.order_by('pk').values(),
        )

        snapshots_before = list(
            ReservationItem.objects.order_by('pk').values(),
        )

        preferences_before = list(
            MonthlySubsidyPreference.objects.order_by('pk').values(),
        )

        rows = self.subsidy_rows()

        self.assertIn(
            ('0002', '1405/10', 'پرداخت آزاد'),
            rows,
        )

        self.assertIn(
            ('0010', '1405/09', 'پرداخت آزاد'),
            rows,
        )

        self.assertEqual(
            list(Reservation.objects.order_by('pk').values()),
            reservations_before,
        )

        self.assertEqual(
            list(ReservationItem.objects.order_by('pk').values()),
            snapshots_before,
        )

        self.assertEqual(
            list(MonthlySubsidyPreference.objects.order_by('pk').values()),
            preferences_before,
        )
