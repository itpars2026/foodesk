from django.core.exceptions import ValidationError
from django.db import models, transaction

from dataclasses import dataclass
from pathlib import Path
from typing import Any

from openpyxl.cell.cell import Cell

from common.excel.cells import cell_text, cell_toman
from common.excel.workbook import open_workbook, validation_messages
from food.models import Drink, Food, Side

CATALOG_SHEETS: dict[str, tuple[type[models.Model], tuple[str, ...]]] = {
    'Foods': (Food, ('name', 'price_toman', 'container_price_toman')),
    'Sides': (Side, ('name', 'price_toman')),
    'Drinks': (Drink, ('name', 'price_toman')),
}


@dataclass(frozen=True)
class CatalogImportRow:
    sheet_name: str
    row_number: int
    model: type[models.Model]
    values: dict[str, Any]


class WorkbookValidationError(Exception):
    def __init__(self, errors: list[str]) -> None:
        self.errors = errors
        super().__init__('\n'.join(errors))


def _open_workbook(path: Path):
    return open_workbook(path, error_class=WorkbookValidationError)


def _cell_text(cell: Cell, *, required: bool = False) -> str:
    return cell_text(cell, required=required)


def _cell_toman(cell: Cell) -> int:
    return cell_toman(cell)


def _model_values(sheet_name: str, cells: tuple[Cell, ...]) -> dict[str, Any]:
    if sheet_name == 'Foods':
        return {
            'name': _cell_text(cells[0], required=True),
            'price': _cell_toman(cells[1]),
            'container_price': _cell_toman(cells[2]),
        }
    return {
        'name': _cell_text(cells[0], required=True),
        'price': _cell_toman(cells[1]),
    }


def _validation_messages(exc: ValidationError) -> str:
    return validation_messages(exc)


def _read_catalog_sheet(workbook, sheet_name, rows, errors):
    model, expected_headers = CATALOG_SHEETS[sheet_name]
    if sheet_name not in workbook.sheetnames:
        errors.append(f'Missing required sheet: {sheet_name}')
        return
    sheet = workbook[sheet_name]
    header_values = tuple(_cell_text(cell) for cell in next(sheet.iter_rows(min_row=1, max_row=1)))
    if header_values != expected_headers:
        errors.append(f'{sheet_name}!1: expected headers {", ".join(expected_headers)}')
        return

    seen_names: set[str] = set()
    sheet_row_count = 0
    for cells in sheet.iter_rows(min_row=2, max_col=len(expected_headers)):
        if all(cell.value is None for cell in cells):
            continue
        row_number = cells[0].row
        try:
            values = _model_values(sheet_name, cells)
            name = values['name']
            if name in seen_names:
                raise ValueError(f'duplicate name: {name}')
            if model.objects.filter(name=name).exists():
                raise ValueError(f'name already exists: {name}')
            instance = model(**values)
            instance.full_clean()
            seen_names.add(name)
            rows.append(
                CatalogImportRow(
                    sheet_name=sheet_name,
                    row_number=row_number,
                    model=model,
                    values=values,
                )
            )
            sheet_row_count += 1
        except (TypeError, ValueError, ValidationError) as exc:
            message = _validation_messages(exc) if isinstance(exc, ValidationError) else str(exc)
            errors.append(f'{sheet_name}!{row_number}: {message}')
    if sheet_row_count == 0:
        errors.append(f'{sheet_name}: no data rows found')


def read_catalog_rows(path: Path) -> list[CatalogImportRow]:
    workbook = _open_workbook(path)
    errors: list[str] = []
    rows: list[CatalogImportRow] = []

    try:
        for sheet_name in CATALOG_SHEETS:
            _read_catalog_sheet(
                workbook,
                sheet_name,
                rows,
                errors,
            )

        if errors:
            raise WorkbookValidationError(errors)

        return rows
    finally:
        workbook.close()


@transaction.atomic
def import_catalog(path: Path, *, dry_run: bool = False) -> dict[str, int]:
    rows = read_catalog_rows(path)
    counts = dict.fromkeys(CATALOG_SHEETS, 0)
    if dry_run:
        for row in rows:
            counts[row.sheet_name] += 1
        return counts

    for row in rows:
        row.model.objects.create(**row.values)
        counts[row.sheet_name] += 1
    return counts
