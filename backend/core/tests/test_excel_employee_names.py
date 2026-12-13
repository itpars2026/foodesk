from django.test import SimpleTestCase

from datetime import date
from io import BytesIO

from openpyxl import Workbook, load_workbook

from food.excel.exports.daily import write_details_sheet
from food.excel.exports.daily_helpers import excel_personnel_number
from food.excel.exports.subsidy import _write_rows
from food.models import Reservation


class ExcelEmployeeNamesTests(SimpleTestCase):
    def daily_record(self, first_name='', last_name=''):
        return {
            'date': date(2026, 12, 13),
            'building': '2101',
            'personnel': '1000001',
            'department': '107',
            'food': 'Test Food',
            'status': Reservation.Status.RESERVED,
            'quantity': 1,
            'sides': {},
            'drinks': {},
            'first_name': first_name,
            'last_name': last_name,
        }

    def roundtrip(self, workbook):
        buffer = BytesIO()
        workbook.save(buffer)
        workbook.close()
        buffer.seek(0)

        result = load_workbook(buffer)
        self.addCleanup(result.close)
        return result.active

    def daily_sheet(self, records):
        workbook = Workbook()

        write_details_sheet(
            workbook.active,
            records,
            [],
            [],
        )

        return self.roundtrip(workbook)

    def subsidy_sheet(
        self,
        first_name='',
        last_name='',
        *,
        included=True,
        historical=True,
    ):
        workbook = Workbook()
        sheet = workbook.active

        sheet.append(
            [
                'کد پرسنلی',
                'ماه شمسی',
                'وضعیت سوبسید',
            ]
        )

        index = 1405 * 12 + 8

        employees = [
            (
                1,
                '1000001',
                1,
                first_name,
                last_name,
            ),
        ]

        _write_rows(
            sheet,
            index,
            employees,
            (
                {},
                {index} if historical else set(),
                {},
            ),
            {1} if included else set(),
        )

        return self.roundtrip(workbook)

    def assert_name_headers(self, sheet):
        self.assertEqual(
            [cell.value for cell in sheet[1]][-2:],
            ['نام', 'نام خانوادگی'],
        )

    def test_daily_without_names_preserves_columns(self):
        sheet = self.daily_sheet(
            [
                self.daily_record(),
            ]
        )

        self.assertEqual(sheet.max_column, 7)

    def test_daily_first_name_only_adds_both_columns(self):
        sheet = self.daily_sheet(
            [
                self.daily_record(first_name='Ali'),
            ]
        )

        self.assertEqual(sheet.max_column, 9)
        self.assert_name_headers(sheet)
        self.assertEqual(sheet['H2'].value, 'Ali')
        self.assertIsNone(sheet['I2'].value)

    def test_daily_last_name_only_adds_both_columns(self):
        sheet = self.daily_sheet(
            [
                self.daily_record(last_name='Ahmadi'),
            ]
        )

        self.assert_name_headers(sheet)
        self.assertIsNone(sheet['H2'].value)
        self.assertEqual(sheet['I2'].value, 'Ahmadi')

    def test_daily_mixed_names_preserve_empty_cells(self):
        sheet = self.daily_sheet(
            [
                self.daily_record('Ali', 'Ahmadi'),
                self.daily_record(),
            ]
        )

        self.assert_name_headers(sheet)

        self.assertEqual(sheet['H2'].value, 'Ali')
        self.assertEqual(sheet['I2'].value, 'Ahmadi')

        self.assertIsNone(sheet['H3'].value)
        self.assertIsNone(sheet['I3'].value)

    def test_daily_empty_report_has_no_name_columns(self):
        sheet = self.daily_sheet([])

        self.assertEqual(sheet.max_column, 7)
        self.assertEqual(sheet.max_row, 1)

    def test_daily_whitespace_names_are_empty(self):
        sheet = self.daily_sheet(
            [
                self.daily_record('   ', '  '),
            ]
        )

        self.assertEqual(sheet.max_column, 7)

    def test_daily_name_formula_is_escaped(self):
        sheet = self.daily_sheet(
            [
                self.daily_record('=1+1', '+TEST'),
            ]
        )

        self.assert_name_headers(sheet)

        self.assertEqual(sheet['H2'].data_type, 's')
        self.assertEqual(sheet['I2'].data_type, 's')

        self.assertEqual(sheet['H2'].value, "'=1+1")
        self.assertEqual(sheet['I2'].value, "'+TEST")

    def test_subsidy_without_names_preserves_columns(self):
        sheet = self.subsidy_sheet()

        self.assertEqual(sheet.max_column, 3)

    def test_subsidy_first_name_only_adds_both_columns(self):
        sheet = self.subsidy_sheet(
            first_name='Ali',
        )

        self.assertEqual(sheet.max_column, 5)
        self.assert_name_headers(sheet)

        self.assertEqual(sheet['D2'].value, 'Ali')
        self.assertIsNone(sheet['E2'].value)

    def test_subsidy_last_name_only_adds_both_columns(self):
        sheet = self.subsidy_sheet(
            last_name='Ahmadi',
        )

        self.assert_name_headers(sheet)
        self.assertIsNone(sheet['D2'].value)
        self.assertEqual(sheet['E2'].value, 'Ahmadi')

    def test_subsidy_both_names(self):
        sheet = self.subsidy_sheet(
            'Ali',
            'Ahmadi',
        )

        self.assert_name_headers(sheet)
        self.assertEqual(sheet['D2'].value, 'Ali')
        self.assertEqual(sheet['E2'].value, 'Ahmadi')

    def test_subsidy_excluded_employee_does_not_add_columns(self):
        sheet = self.subsidy_sheet(
            'Ali',
            'Ahmadi',
            included=False,
        )

        self.assertEqual(sheet.max_column, 3)
        self.assertEqual(sheet.max_row, 1)

    def test_subsidy_empty_history_has_no_name_columns(self):
        sheet = self.subsidy_sheet(
            'Ali',
            'Ahmadi',
            historical=False,
        )

        self.assertEqual(sheet.max_column, 3)
        self.assertEqual(sheet.max_row, 1)

    def test_subsidy_formula_is_escaped(self):
        sheet = self.subsidy_sheet(
            '=1+1',
            '@TEST',
        )

        self.assertEqual(sheet['D2'].data_type, 's')
        self.assertEqual(sheet['E2'].data_type, 's')

        self.assertEqual(sheet['D2'].value, "'=1+1")
        self.assertEqual(sheet['E2'].value, "'@TEST")

    def test_personnel_number_preserves_leading_zeros(self):
        self.assertEqual(
            excel_personnel_number('001001'),
            '001001',
        )

    def test_regular_personnel_number_remains_numeric(self):
        self.assertEqual(
            excel_personnel_number('1000001'),
            1000001,
        )

    def test_long_personnel_number_preserves_precision(self):
        number = '1234567890123456'

        self.assertEqual(
            excel_personnel_number(number),
            number,
        )
