from django.core.exceptions import ValidationError

from dataclasses import dataclass
from pathlib import Path

from openpyxl import load_workbook
from openpyxl.cell.cell import Cell

from common.excel.cells import cell_text
from common.excel.workbook import open_workbook, validation_messages
from core.models import CustomUser, Profile
from core.services.employee_import import apply_employee_rows
from core.validators import (
    normalize_personnel_number,
    validate_national_id,
    validate_reference_number,
)

EMPLOYEE_SHEET = 'Employees'

EMPLOYEE_HEADERS = (
    'personnel_number',
    'national_id',
    'building_number',
    'department_number',
    'is_active',
)


@dataclass(frozen=True)
class EmployeeImportRow:
    row_number: int
    personnel_number: str
    national_id: str
    building_number: str
    department_number: str
    is_active: bool
    first_name: str = ''
    last_name: str = ''


class WorkbookValidationError(Exception):
    def __init__(self, errors: list[str]) -> None:
        self.errors = errors
        super().__init__('\n'.join(errors))


def _open_workbook(path: Path):
    return open_workbook(path, error_class=WorkbookValidationError)


def _cell_text(cell: Cell, *, required: bool = False) -> str:
    return cell_text(
        cell,
        required=required,
        normalize_integral_float=True,
    )


def _cell_boolean(cell: Cell) -> bool:
    if cell.data_type == 'f':
        raise ValueError('formulas are not allowed')

    value = cell.value

    if isinstance(value, bool):
        return value

    if isinstance(value, int) and value in {0, 1}:
        return bool(value)

    normalized = str(value).strip().lower()

    if normalized in {'true', 'yes', '1', 'active'}:
        return True

    if normalized in {'false', 'no', '0', 'inactive'}:
        return False

    raise ValueError('use TRUE or FALSE')


def _national_id_text(cell: Cell) -> str:
    if cell.data_type == 'f':
        raise ValueError('formulas are not allowed')

    if cell.data_type != 's':
        raise ValueError('national_id must be stored as Excel text')

    national_id = _cell_text(cell, required=True)
    return validate_national_id(national_id)


def _validation_messages(exc: ValidationError) -> str:
    return validation_messages(exc)


def read_employee_rows(path, *, max_rows=None) -> list[EmployeeImportRow]:
    workbook = (
        _open_workbook(path)
        if isinstance(path, Path)
        else load_workbook(path, read_only=True, data_only=False, keep_links=False)
    )
    errors: list[str] = []

    try:
        if EMPLOYEE_SHEET not in workbook.sheetnames:
            raise WorkbookValidationError([f'Missing required sheet: {EMPLOYEE_SHEET}'])

        sheet = workbook[EMPLOYEE_SHEET]

        if max_rows is not None:
            if (sheet.max_column or 0) > 7 or (sheet.max_row or 0) > max_rows + 1:
                raise WorkbookValidationError(['Workbook exceeds the allowed dimensions.'])
            sheet.reset_dimensions()
        header_values = tuple(
            _cell_text(cell)
            for cell in next(sheet.iter_rows(min_row=1, max_row=1, max_col=7 if max_rows is not None else None))
        )

        while header_values and not header_values[-1]:
            header_values = header_values[:-1]
        optional = header_values[len(EMPLOYEE_HEADERS) :]
        if (
            header_values[: len(EMPLOYEE_HEADERS)] != EMPLOYEE_HEADERS
            or any(name not in ('first_name', 'last_name') for name in optional)
            or len(set(optional)) != len(optional)
        ):
            raise WorkbookValidationError([f'{EMPLOYEE_SHEET}!1: expected headers {", ".join(EMPLOYEE_HEADERS)}'])

        rows: list[EmployeeImportRow] = []
        seen_personnel_numbers: set[str] = set()

        for index, cells in enumerate(sheet.iter_rows(min_row=2, max_col=len(header_values)), start=2):
            if max_rows is not None and index > max_rows + 1:
                raise WorkbookValidationError(['Workbook exceeds the allowed dimensions.'])
            if all(cell.value is None for cell in cells):
                continue

            row_number = next(cell.row for cell in cells if cell.value is not None)

            try:
                personnel_number = normalize_personnel_number(
                    _cell_text(
                        cells[0],
                        required=True,
                    )
                )

                if len(personnel_number) > Profile._meta.get_field('personnel_number').max_length:
                    raise ValueError('personnel_number exceeds maximum length')
                CustomUser._meta.get_field('username').clean(personnel_number, None)
                names = {name: _cell_text(cells[index]) for index, name in enumerate(header_values) if name in optional}
                for name, value in names.items():
                    CustomUser._meta.get_field(name).clean(value, None)

                row = EmployeeImportRow(
                    row_number=row_number,
                    personnel_number=personnel_number,
                    national_id=_national_id_text(cells[1]) if cells[1].value not in (None, '') else '',
                    building_number=validate_reference_number(
                        _cell_text(cells[2], required=True), field_name='building_number', max_length=5
                    ),
                    department_number=validate_reference_number(
                        _cell_text(cells[3], required=True), field_name='department_number', max_length=3
                    ),
                    is_active=_cell_boolean(cells[4]),
                    **names,
                )

                if personnel_number in seen_personnel_numbers:
                    raise ValueError(f'duplicate personnel_number: {personnel_number}')

                seen_personnel_numbers.add(personnel_number)
                rows.append(row)

            except ValidationError as exc:
                errors.append(f'{EMPLOYEE_SHEET}!{row_number}: {_validation_messages(exc)}')

            except (TypeError, ValueError) as exc:
                errors.append(f'{EMPLOYEE_SHEET}!{row_number}: {exc}')

        if not rows and not errors:
            errors.append(f'{EMPLOYEE_SHEET}: no data rows found')

        if errors:
            raise WorkbookValidationError(errors)

        return rows

    finally:
        workbook.close()


def import_employees(path: Path, *, dry_run: bool = False) -> int:
    rows = read_employee_rows(path)
    try:
        return apply_employee_rows(rows, dry_run=dry_run)
    except ValidationError as exc:
        raise WorkbookValidationError(exc.messages) from exc
