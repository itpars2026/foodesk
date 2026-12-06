from django.core.exceptions import ValidationError
from django.test import SimpleTestCase

from io import BytesIO
from pathlib import Path
import tempfile
from types import SimpleNamespace

from openpyxl import Workbook, load_workbook

from common.excel.cells import cell_text, cell_toman
from common.excel.formatting import configure_sheet
from common.excel.security import escape_formula
from common.excel.workbook import (
    open_workbook,
    validation_messages,
    workbook_response,
)


class TestWorkbookError(Exception):
    pass


class ExcelCellTests(SimpleTestCase):
    def make_cell(self, value, data_type='s'):
        return SimpleNamespace(
            value=value,
            data_type=data_type,
        )

    def test_text_conversion(self):
        for value, expected in (
            (None, ''),
            ('  hello  ', 'hello'),
            (0, '0'),
            (False, 'False'),
            (True, 'True'),
            (123.0, '123.0'),
            (123.5, '123.5'),
            ('0002', '0002'),
        ):
            with self.subTest(value=value):
                self.assertEqual(
                    cell_text(self.make_cell(value)),
                    expected,
                )

    def test_integral_float_normalization(self):
        for value, expected in (
            (123.0, '123'),
            (123.5, '123.5'),
            (False, 'False'),
            ('0002', '0002'),
            ('123.0', '123.0'),
        ):
            with self.subTest(value=value):
                self.assertEqual(
                    cell_text(
                        self.make_cell(value),
                        normalize_integral_float=True,
                    ),
                    expected,
                )

    def test_required_text(self):
        for value in (None, '', '   '):
            with (
                self.subTest(value=value),
                self.assertRaisesRegex(
                    ValueError,
                    'value is required',
                ),
            ):
                cell_text(
                    self.make_cell(value),
                    required=True,
                )

    def test_formula_text_is_rejected(self):
        with self.assertRaisesRegex(
            ValueError,
            'formulas are not allowed',
        ):
            cell_text(self.make_cell('=1+1', 'f'))

    def test_valid_toman_prices(self):
        for value, expected in (
            (0, 0),
            (100_000, 100_000),
            (120_000.0, 120_000),
        ):
            with self.subTest(value=value):
                result = cell_toman(
                    self.make_cell(value, 'n'),
                )
                self.assertEqual(result, expected)
                self.assertIs(type(result), int)

    def test_invalid_toman_prices(self):
        for value in (
            None,
            True,
            False,
            '120000',
            1.5,
        ):
            with (
                self.subTest(value=value),
                self.assertRaisesRegex(
                    ValueError,
                    'price must be a whole number in Toman',
                ),
            ):
                cell_toman(self.make_cell(value))

    def test_negative_price_is_rejected(self):
        with self.assertRaisesRegex(
            ValueError,
            'price cannot be negative',
        ):
            cell_toman(self.make_cell(-1, 'n'))

    def test_formula_price_is_rejected(self):
        with self.assertRaisesRegex(
            ValueError,
            'formulas are not allowed',
        ):
            cell_toman(self.make_cell('=100', 'f'))


class ExcelSecurityTests(SimpleTestCase):
    def test_formula_prefixes_are_escaped(self):
        for value in (
            '=1+1',
            '+123',
            '-123',
            '@SUM(A1)',
            '  =1+1',
            '\t=1+1',
        ):
            with self.subTest(value=value):
                self.assertEqual(
                    escape_formula(value),
                    "'" + value,
                )

    def test_normal_text_is_unchanged(self):
        for value in (
            '',
            'hello',
            '0002',
            '123.0',
            'غذای اصلی',
            'a+b',
        ):
            with self.subTest(value=value):
                self.assertEqual(
                    escape_formula(value),
                    value,
                )

    def test_escaped_formula_is_stored_as_text(self):
        workbook = Workbook()
        workbook.active['A1'] = escape_formula('=1+1')

        output = BytesIO()
        workbook.save(output)
        workbook.close()

        result = load_workbook(
            BytesIO(output.getvalue()),
            data_only=False,
        )

        try:
            self.assertEqual(result.active['A1'].data_type, 's')
            self.assertEqual(result.active['A1'].value, "'=1+1")
        finally:
            result.close()


class ExcelWorkbookTests(SimpleTestCase):
    def test_invalid_extension(self):
        with self.assertRaisesRegex(
            TestWorkbookError,
            'Only .xlsx files are supported',
        ):
            open_workbook(
                Path('invalid.csv'),
                error_class=TestWorkbookError,
            )

    def test_missing_workbook(self):
        with (
            tempfile.TemporaryDirectory() as directory,
            self.assertRaisesRegex(
                TestWorkbookError,
                'File does not exist',
            ),
        ):
            open_workbook(
                Path(directory) / 'missing.xlsx',
                error_class=TestWorkbookError,
            )

    def test_open_workbook_preserves_formulas(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / 'test.xlsx'

            workbook = Workbook()
            workbook.active['A1'] = '=1+1'
            workbook.save(path)
            workbook.close()

            loaded = open_workbook(
                path,
                error_class=TestWorkbookError,
            )

            try:
                self.assertTrue(loaded.read_only)
                self.assertEqual(loaded.active['A1'].data_type, 'f')
            finally:
                loaded.close()

    def test_validation_messages_from_list(self):
        error = ValidationError(['first', 'second'])

        self.assertEqual(
            validation_messages(error),
            'first; second',
        )

    def test_validation_messages_from_dictionary(self):
        error = ValidationError(
            {'name': ['required', 'invalid']},
        )

        self.assertEqual(
            validation_messages(error),
            'name: required, invalid',
        )

    def test_worksheet_configuration(self):
        workbook = Workbook()
        sheet = workbook.active
        sheet.append(['name', 'price'])
        sheet.append(['food', 100])

        configure_sheet(sheet)

        self.assertTrue(sheet.sheet_view.rightToLeft)
        self.assertEqual(sheet.freeze_panes, 'A2')
        self.assertEqual(sheet.auto_filter.ref, 'A1:B2')

        workbook.close()

    def test_workbook_http_response(self):
        workbook = Workbook()
        workbook.active['A1'] = 'test'

        response = workbook_response(
            workbook,
            'test.xlsx',
            close=True,
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response['Content-Disposition'],
            'attachment; filename="test.xlsx"',
        )
        self.assertEqual(
            response['Content-Type'],
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        )

        loaded = load_workbook(BytesIO(response.content))

        try:
            self.assertEqual(loaded.active['A1'].value, 'test')
        finally:
            loaded.close()
