from collections import defaultdict

from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter

from common.excel.formatting import configure_sheet
from common.excel.security import escape_formula


def safe_label(value):
    """Make database-sourced text safe when saved as an Excel value."""
    return escape_formula(str(value or ''))


def excel_personnel_number(value):
    text = str(value or '')
    # Excel stores numeric values with at most 15 significant digits.
    if text.isascii() and text.isdecimal() and len(text) <= 15 and not text.startswith('0'):
        return int(text)
    return safe_label(text)


def key_sort(value):
    text = str(value or '')
    if text.isdecimal():
        return (0, int(text), text)
    return (1, text)


def quantities(item, kind):
    """Use versioned reservation children, with a legacy single-selection fallback."""
    if kind == 'side':
        entries = item.side_items.all()
        legacy = (item.side_id, item.side.name if item.side_id else '', item.side_quantity)
        name_attr = 'side'
    else:
        entries = item.drink_items.all()
        legacy = (item.drink_id, item.drink.name if item.drink_id else '', item.drink_quantity)
        name_attr = 'drink'

    amounts = defaultdict(int)
    if entries:
        for entry in entries:
            amounts[getattr(entry, name_attr).name] += entry.quantity
    elif legacy[0] and legacy[2] > 0:
        amounts[legacy[1]] += legacy[2]
    return amounts


def format_sheet(sheet, text_columns=()):
    configure_sheet(sheet)
    sheet.row_dimensions[1].height = 30
    for cell in sheet[1]:
        cell.fill = PatternFill('solid', fgColor='176477')
        cell.font = Font(bold=True, color='FFFFFF')
        cell.alignment = Alignment(horizontal='center', vertical='center')
    for column_index, cells in enumerate(sheet.columns, start=1):
        label = str(cells[0].value or '')
        width = min(42, max(16, len(label) + 5))
        sheet.column_dimensions[get_column_letter(column_index)].width = width
    for row in sheet.iter_rows(min_row=2):
        for cell in row:
            cell.alignment = Alignment(horizontal='right', vertical='center')
            if cell.column in text_columns:
                cell.number_format = '@'
                cell.data_type = 's'
            elif isinstance(cell.value, int):
                cell.number_format = '#,##0'
