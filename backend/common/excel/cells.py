from openpyxl.cell.cell import Cell


def cell_text(
    cell: Cell,
    *,
    required: bool = False,
    normalize_integral_float: bool = False,
) -> str:
    if cell.data_type == 'f':
        raise ValueError('formulas are not allowed')

    value = cell.value

    if value is None:
        text = ''
    elif normalize_integral_float and isinstance(value, float) and value.is_integer():
        text = str(int(value))
    else:
        text = str(value).strip()

    if required and not text:
        raise ValueError('value is required')

    return text


def cell_toman(cell: Cell) -> int:
    if cell.data_type == 'f':
        raise ValueError('formulas are not allowed')

    value = cell.value

    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise ValueError('price must be a whole number in Toman')

    if isinstance(value, float) and not value.is_integer():
        raise ValueError('price must be a whole number in Toman')

    amount = int(value)

    if amount < 0:
        raise ValueError('price cannot be negative')

    return amount
