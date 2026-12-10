from rest_framework.exceptions import APIException

from django.core.exceptions import ValidationError
from django.db import connection, transaction

from dataclasses import dataclass
from datetime import date, datetime
from pathlib import Path

import jdatetime
from openpyxl.cell.cell import Cell

from common.excel.cells import cell_text, cell_toman
from common.excel.workbook import open_workbook
from food.jalali import parse_jalali_date
from food.models import Drink, Food, Menu, MenuCategory, Side
from food.services.monthly_pricing import (
    MonthlyPriceConflict,
    MonthlyPricingService,
)
from food.validators import normalize_category, validate_price

MAX_WORKBOOK_ROWS = 1001

MENU_SHEET = 'Foods'
MENU_HEADERS = (
    'date',
    'category',
    'name',
    'price_toman',
    'container_price_toman',
    'special_container_price_toman',
)
CATALOG_SHEETS = {
    'Sides': (Side, ('name', 'price_toman')),
    'Drinks': (Drink, ('name', 'price_toman')),
}


class MenuWorkbookValidationError(Exception):
    def __init__(self, errors: list[str]) -> None:
        self.errors = errors
        super().__init__('\n'.join(errors))


class MenuWorkbookPriceConflict(MenuWorkbookValidationError):
    def __init__(self, *, year, month, conflicts):
        self.payload = {
            'code': 'monthly_price_conflict',
            'jalali_year': year,
            'jalali_month': month,
            'conflicts': conflicts,
        }

        super().__init__(
            [
                'Conflicting monthly price',
            ]
        )


def _error_messages(detail):
    if isinstance(detail, dict):
        return [message for value in detail.values() for message in _error_messages(value)]

    if isinstance(detail, (list, tuple)):
        return [message for value in detail for message in _error_messages(value)]

    return [str(detail)]


@dataclass(frozen=True)
class MenuImportRow:
    row_number: int
    menu_date: date
    category: MenuCategory
    food_name: str
    meal_price: int
    container_price: int
    is_existing: bool

    @property
    def food_price(self) -> int:
        return self.meal_price + self.container_price


def _cell_text(cell: Cell, *, required: bool = False) -> str:
    return cell_text(cell, required=required)


def _cell_date(cell: Cell) -> date:
    if cell.data_type == 'f':
        raise ValueError('formulas are not allowed')
    if isinstance(cell.value, datetime):
        return cell.value.date()
    if isinstance(cell.value, date):
        return cell.value
    if isinstance(cell.value, str):
        text = cell.value.strip()
        if '/' in text:
            return parse_jalali_date(text)
        try:
            return date.fromisoformat(text)
        except ValueError as exc:
            raise ValueError('date must be an Excel date, Gregorian YYYY-MM-DD, or Jalali YYYY/MM/DD') from exc
    raise ValueError('date must be an Excel date, Gregorian YYYY-MM-DD, or Jalali YYYY/MM/DD')


def _cell_toman(cell: Cell) -> int:
    return validate_price(cell_toman(cell))


def _optional_toman(cell: Cell) -> int:
    return 0 if cell.value is None or cell.value == '' else _cell_toman(cell)


def _validate_workbook_sheets(workbook, errors):
    expected_sheets = {MENU_SHEET, *CATALOG_SHEETS}
    unexpected_sheets = set(workbook.sheetnames) - expected_sheets
    if unexpected_sheets:
        errors.append(f'Unexpected sheets: {", ".join(sorted(unexpected_sheets))}')
    if MENU_SHEET not in workbook.sheetnames:
        raise MenuWorkbookValidationError([f'Missing required sheet: {MENU_SHEET}'])


def _validate_sheet_dimensions(workbook):
    expected_columns = {
        MENU_SHEET: len(MENU_HEADERS),
        **{name: len(headers) for name, (_, headers) in CATALOG_SHEETS.items()},
    }

    errors = []

    for name in workbook.sheetnames:
        if name not in expected_columns:
            continue

        sheet = workbook[name]
        limit = expected_columns[name]

        # Do not trust dimensions declared in uploaded XML.
        sheet.reset_dimensions()

        for row_number, cells in enumerate(
            sheet.iter_rows(),
            start=1,
        ):
            if row_number > MAX_WORKBOOK_ROWS:
                errors.append(f'{name}: maximum row count exceeded.')
                break

            if len(cells) > limit and any(cell.value is not None for cell in cells[limit:]):
                errors.append(f'{name}!{row_number}: unexpected extra columns.')
                break

    if errors:
        raise MenuWorkbookValidationError(errors)


def _validate_catalog_headers(workbook, errors):
    for sheet_name, (_, expected_headers) in CATALOG_SHEETS.items():
        if sheet_name not in workbook.sheetnames:
            errors.append(f'Missing required sheet: {sheet_name}')
            continue
        catalog_headers = tuple(
            _cell_text(cell)
            for cell in next(workbook[sheet_name].iter_rows(min_row=1, max_row=1, max_col=len(expected_headers)))
        )
        if catalog_headers != expected_headers:
            errors.append(f'{sheet_name}!1: expected headers {", ".join(expected_headers)}')


def _validate_menu_headers(workbook, errors):
    sheet = workbook[MENU_SHEET]
    headers = tuple(_cell_text(cell) for cell in next(sheet.iter_rows(min_row=1, max_row=1, max_col=len(MENU_HEADERS))))
    if headers != MENU_HEADERS:
        errors.append(f'{MENU_SHEET}!1: expected headers {", ".join(MENU_HEADERS)}')
    return sheet


def _category_lookup() -> dict[str, dict[int, MenuCategory]]:
    lookup = {}

    for category in MenuCategory.objects.all():
        for value in (category.name, category.slug):
            key = normalize_category(value)

            lookup.setdefault(key, {})[category.pk] = category

    return lookup


def _resolve_category(value: str, lookup) -> MenuCategory:
    matches = lookup.get(normalize_category(value), {})

    if not matches:
        raise ValueError(f'unknown menu category: {value}')

    if len(matches) != 1:
        raise ValueError(f'ambiguous menu category: {value}')

    category = next(iter(matches.values()))

    if not category.is_active:
        raise ValueError(f'inactive menu category: {value}')

    return category


def _read_food_rows(sheet, rows, errors):
    categories = _category_lookup()
    seen_keys: set[tuple[date, int]] = set()

    for cells in sheet.iter_rows(
        min_row=2,
        max_col=len(MENU_HEADERS),
    ):
        if all(cell.value is None for cell in cells):
            continue

        row_number = cells[0].row

        try:
            menu_date = _cell_date(cells[0])

            category = _resolve_category(
                _cell_text(cells[1], required=True),
                categories,
            )

            food_name = _cell_text(
                cells[2],
                required=True,
            )

            meal_price = _cell_toman(cells[3])

            container_prices = (
                _cell_toman(cells[4]),
                _optional_toman(cells[5]),
            )

            container_price = max(container_prices)

            validate_price(meal_price + container_price)

            key = (menu_date, category.pk)

            if key in seen_keys:
                raise ValueError(f'duplicate menu date and category: {menu_date.isoformat()}, {category.slug}')

            seen_keys.add(key)

            if len(food_name) > Food._meta.get_field('name').max_length:
                raise ValueError('food name exceeds maximum length')

            existing = Menu.objects.filter(
                date=menu_date,
                category=category,
            ).first()

            if Menu.objects.filter(
                date=menu_date,
                category__isnull=True,
            ).exists():
                raise ValueError('uncategorized legacy menu exists on this date; assign legacy menus first')

            if existing and existing.food.name != food_name:
                raise ValueError('a menu for this date and category already exists with different food')

            rows.append(
                MenuImportRow(
                    row_number=row_number,
                    menu_date=menu_date,
                    category=category,
                    food_name=food_name,
                    meal_price=meal_price,
                    container_price=container_price,
                    is_existing=existing is not None,
                )
            )

        except (TypeError, ValueError, ValidationError) as exc:
            errors.append(f'{MENU_SHEET}!{row_number}: {exc}')


def _read_catalog_rows(workbook, errors, row_locations=None):
    result = {}

    for sheet_name, (_, expected_headers) in CATALOG_SHEETS.items():
        rows = {}
        result[sheet_name] = rows

        if sheet_name not in workbook.sheetnames:
            continue

        sheet = workbook[sheet_name]

        for cells in sheet.iter_rows(
            min_row=2,
            max_col=len(expected_headers),
        ):
            if all(cell.value is None for cell in cells):
                continue

            row_number = cells[0].row

            try:
                name = _cell_text(cells[0], required=True)
                price = _cell_toman(cells[1])

                if name in rows:
                    raise ValueError(f'duplicate name: {name}')

                rows[name] = price

                if row_locations is not None:
                    row_locations[(sheet_name, name)] = [
                        row_number,
                    ]

            except (TypeError, ValueError, ValidationError) as exc:
                errors.append(f'{sheet_name}!{row_number}: {exc}')

    return result


def _read_workbook(path: Path, *, row_locations=None):
    workbook = open_workbook(
        path,
        error_class=MenuWorkbookValidationError,
    )

    errors = []
    rows = []

    try:
        _validate_workbook_sheets(workbook, errors)
        _validate_sheet_dimensions(workbook)
        _validate_catalog_headers(workbook, errors)

        sheet = _validate_menu_headers(workbook, errors)

        _read_food_rows(sheet, rows, errors)
        catalog_rows = _read_catalog_rows(
            workbook,
            errors,
            row_locations,
        )

        if not rows:
            errors.append(f'{MENU_SHEET}: no data rows found')

        months = set()
        foods = {}

        for row in rows:
            jalali = jdatetime.date.fromgregorian(
                date=row.menu_date,
            )

            months.add((jalali.year, jalali.month))

            price = {
                'name': row.food_name,
                'price': row.meal_price,
                'container_price': row.container_price,
            }

            previous = foods.get(row.food_name)

            if previous is not None and previous != price:
                errors.append(f'{MENU_SHEET}!{row.row_number}: conflicting monthly price for {row.food_name}')

            foods[row.food_name] = price

        if len(months) > 1:
            errors.append('Workbook must contain exactly one Jalali month.')

        if errors:
            raise MenuWorkbookValidationError(errors)

        year, month = next(iter(months))

        return rows, catalog_rows, list(foods.values()), year, month

    finally:
        workbook.close()


def read_menu_rows(path: Path) -> list[MenuImportRow]:
    rows, _, _, _, _ = _read_workbook(path)

    return rows


def _resolve_catalog_product(model, *, name, defaults, actor):
    lock_key = f'food.monthly-import:{model._meta.label_lower}:{name}'

    with connection.cursor() as cursor:
        cursor.execute(
            'SELECT pg_advisory_xact_lock(hashtextextended(%s, 0))',
            [lock_key],
        )

    matches = list(model.objects.filter(name=name).order_by('pk')[:2])

    if len(matches) > 1:
        raise MenuWorkbookValidationError([f'Ambiguous catalog product: {model._meta.label_lower}: {name}'])

    if matches:
        return matches[0], False

    permission = f'food.add_{model._meta.model_name}'

    if not actor.has_perm(permission):
        raise MenuWorkbookValidationError([f'Missing required permission: {permission}'])

    item = model(name=name, **defaults)
    item.full_clean()
    item.save(force_insert=True)

    return item, True


@transaction.atomic
def import_monthly_menu(
    path: Path,
    *,
    actor,
    dry_run: bool = False,
) -> dict[str, int]:
    try:
        MonthlyPricingService.authorize_import(actor)

        row_locations = {}

        rows, catalog_rows, foods, year, month = _read_workbook(
            path,
            row_locations=row_locations,
        )

        for row in rows:
            row_locations.setdefault(
                (MENU_SHEET, row.food_name),
                [],
            ).append(row.row_number)

        product_locations = {}

        counts = {
            'menus_created': 0,
            'menus_unchanged': 0,
            'foods': 0,
            'sides': 0,
            'drinks': 0,
        }

        prices = {
            'foods': [],
            'sides': [],
            'drinks': [],
        }

        resolved_foods = {}

        for food_row in sorted(foods, key=lambda item: item['name']):
            name = food_row['name']

            defaults = {
                'price': food_row['price'],
                'container_price': food_row['container_price'],
            }

            food, created = _resolve_catalog_product(
                Food,
                name=name,
                defaults=defaults,
                actor=actor,
            )

            counts['foods'] += int(created)
            resolved_foods[name] = food

            product_locations[('foods', food.pk)] = {
                'sheet': MENU_SHEET,
                'product_name': name,
                'rows': row_locations[(MENU_SHEET, name)],
            }

            prices['foods'].append(
                {
                    'food_id': food.pk,
                    **defaults,
                }
            )

        for sheet_name, (model, _) in CATALOG_SHEETS.items():
            key = sheet_name.lower()
            id_field = f'{key.removesuffix("s")}_id'

            for name, price in sorted(catalog_rows[sheet_name].items()):
                item, created = _resolve_catalog_product(
                    model,
                    name=name,
                    defaults={'price': price},
                    actor=actor,
                )

                counts[key] += int(created)

                product_locations[(key, item.pk)] = {
                    'sheet': sheet_name,
                    'product_name': name,
                    'rows': row_locations[(sheet_name, name)],
                }

                prices[key].append(
                    {
                        id_field: item.pk,
                        'price': price,
                    }
                )

        try:
            period = MonthlyPricingService.import_prices(
                year=year,
                month=month,
                actor=actor,
                **prices,
            )
        except MonthlyPriceConflict as exc:
            conflicts = [
                {
                    **conflict,
                    **product_locations[(conflict['kind'], conflict['product_id'])],
                    'difference': (conflict['uploaded_price'] - conflict['existing_price']),
                }
                for conflict in exc.conflicts
            ]

            raise MenuWorkbookPriceConflict(
                year=exc.year,
                month=exc.month,
                conflicts=conflicts,
            ) from exc

        for row in sorted(rows, key=lambda item: (item.menu_date, item.category.pk)):
            food = resolved_foods[row.food_name]

            existing = Menu.objects.filter(
                date=row.menu_date,
                category=row.category,
            ).first()

            if existing is not None:
                if existing.food_id != food.pk:
                    raise MenuWorkbookValidationError(
                        [f'{MENU_SHEET}!{row.row_number}: a menu for this date already exists with different food']
                    )

                counts['menus_unchanged'] += 1
                continue

            if period.is_locked:
                raise MenuWorkbookValidationError(['Cannot import new menus into a locked pricing period.'])

            if not actor.has_perm('food.add_menu'):
                raise MenuWorkbookValidationError(['Missing required permission: food.add_menu'])

            Menu.objects.create(
                date=row.menu_date,
                food=food,
                food_price=row.food_price,
                category=row.category,
            )

            counts['menus_created'] += 1

        if dry_run:
            transaction.set_rollback(True)

        return counts

    except APIException as exc:
        raise MenuWorkbookValidationError(
            _error_messages(exc.detail),
        ) from exc
    except ValidationError as exc:
        raise MenuWorkbookValidationError(
            exc.messages,
        ) from exc
