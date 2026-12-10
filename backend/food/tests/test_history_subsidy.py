"""Tests for personal subsidy history API and Excel export."""

from django.test import TestCase, override_settings
from django.urls import reverse

from io import BytesIO

import jdatetime
from openpyxl import load_workbook

from core.models import Building, Department, MonthlySubsidyPreference
from core.services import create_employee
from food.models import (
    Food,
    Menu,
    MenuCategory,
    Reservation,
    ReservationItem,
)
from food.tests import prepare_monthly_prices


@override_settings(MONTHLY_SUBSIDY_ENABLED=True)
class PersonalHistorySubsidyTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        building = Building.objects.create(
            number='21',
            is_active=True,
        )
        department = Department.objects.create(
            number='001',
            is_active=True,
        )

        cls.user = create_employee(
            national_id='0012345678',
            personnel_number='9001',
            building_number=building.number,
            department_number=department.number,
        )
        cls.other_user = create_employee(
            national_id='0012345679',
            personnel_number='9002',
            building_number=building.number,
            department_number=department.number,
        )

        for user in (cls.user, cls.other_user):
            user.must_change_password = False
            user.save(update_fields=['must_change_password'])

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

        prepared_months = set()

        def reserve(user, year, month, day, cancelled=False):
            menu = Menu.objects.create(
                category=category,
                date=jdatetime.date(
                    year,
                    month,
                    day,
                ).togregorian(),
                food=food,
            )
            if (year, month) not in prepared_months:
                prepare_monthly_prices(menu)
                prepared_months.add((year, month))
            reservation = Reservation.objects.create(
                user=user,
                menu=menu,
                status=(Reservation.Status.CANCELLED if cancelled else Reservation.Status.RESERVED),
            )
            ReservationItem.objects.create(
                reservation=reservation,
                food_price=110_000,
                food_quantity=1,
                is_current=True,
                is_cancelled=cancelled,
            )

        reserve(cls.user, 1405, 9, 5)
        reserve(cls.user, 1405, 8, 5)
        reserve(cls.user, 1405, 7, 5, cancelled=True)
        reserve(cls.other_user, 1405, 9, 6)

        MonthlySubsidyPreference.objects.create(
            profile=cls.user.profile,
            jalali_year=1405,
            jalali_month=8,
            receive_subsidy=False,
        )

        MonthlySubsidyPreference.objects.create(
            profile=cls.other_user.profile,
            jalali_year=1405,
            jalali_month=9,
            receive_subsidy=False,
        )

    def setUp(self):
        self.client.force_login(self.user)

    def test_api_returns_correct_monthly_statuses(self):
        response = self.client.get(reverse('reservation-history-subsidies'))

        self.assertEqual(response.status_code, 200, response.content)

        self.assertEqual(
            response.json()['months'],
            [
                {
                    'jalali_month': '1405-09',
                    'status': 'دریافت یارانه',
                },
                {
                    'jalali_month': '1405-08',
                    'status': 'پرداخت آزاد',
                },
                {
                    'jalali_month': '1405-07',
                    'status': 'بدون سفارش',
                },
            ],
        )

    def test_excel_matches_personal_api(self):
        api_response = self.client.get(reverse('reservation-history-subsidies'))
        self.assertEqual(api_response.status_code, 200)

        expected = {row['jalali_month'].replace('-', '/'): row['status'] for row in api_response.json()['months']}

        response = self.client.get(reverse('reservation-history-export'))
        self.assertEqual(response.status_code, 200, response.content)

        workbook = load_workbook(BytesIO(response.content))

        self.assertEqual(
            workbook.sheetnames,
            [
                'خلاصه ماهانه',
                'جزئیات رزروها',
                'تاریخچه ویرایش‌ها',  # noqa: RUF001
            ],
        )

        sheet = workbook['خلاصه ماهانه']
        self.assertEqual(
            sheet.cell(1, 10).value,
            'وضعیت سوبسید',
        )

        actual = {row[0]: row[9] for row in list(sheet.values)[1:]}

        self.assertEqual(actual, expected)
        workbook.close()

    @override_settings(MONTHLY_SUBSIDY_ENABLED=False)
    def test_disabled_flag_hides_excel_subsidy_and_preserves_data(self):
        before = list(
            MonthlySubsidyPreference.objects.order_by('pk').values_list(
                'pk',
                'profile_id',
                'jalali_year',
                'jalali_month',
                'receive_subsidy',
            )
        )

        response = self.client.get(reverse('reservation-history-export'))
        self.assertEqual(response.status_code, 200, response.content)

        workbook = load_workbook(BytesIO(response.content))

        self.assertEqual(
            workbook.sheetnames,
            ['خلاصه ماهانه', 'جزئیات رزروها', 'تاریخچه ویرایش‌ها'],  # noqa: RUF001
        )

        summary = workbook['خلاصه ماهانه']
        self.assertEqual(summary.max_column, 10)
        self.assertEqual(
            summary.cell(1, 10).value,
            'لغوشده به علت تعطیلی',
        )
        self.assertEqual(summary.cell(1, 9).value, 'جمع کل (تومان)')

        self.assertEqual(summary.max_row, 4)
        self.assertEqual(
            [row[0] for row in list(summary.values)[1:]],
            ['1405/09', '1405/08', '1405/07'],
        )

        self.assertNotIn(
            'وضعیت سوبسید',
            [cell.value for cell in summary[1]],
        )

        self.assertGreater(
            workbook['جزئیات رزروها'].max_row,
            1,
        )

        after = list(
            MonthlySubsidyPreference.objects.order_by('pk').values_list(
                'pk',
                'profile_id',
                'jalali_year',
                'jalali_month',
                'receive_subsidy',
            )
        )
        self.assertEqual(after, before)

        workbook.close()

    def test_other_users_preference_is_not_exposed(self):
        response = self.client.get(reverse('reservation-history-subsidies'))
        self.assertEqual(response.status_code, 200)

        months = {row['jalali_month']: row['status'] for row in response.json()['months']}

        # Other user's month 9 preference is disabled,
        # but current user's subsidy remains enabled.
        self.assertEqual(
            months['1405-09'],
            'دریافت یارانه',
        )
