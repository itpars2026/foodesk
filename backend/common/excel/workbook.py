from django.core.exceptions import ValidationError
from django.http import HttpResponse

from io import BytesIO
from pathlib import Path

from openpyxl import load_workbook


def open_workbook(path: Path, *, error_class):
    if path.suffix.lower() != '.xlsx':
        raise error_class(['Only .xlsx files are supported.'])

    if not path.is_file():
        raise error_class([f'File does not exist: {path}'])

    try:
        return load_workbook(path, read_only=True, data_only=False)
    except (OSError, ValueError) as exc:
        raise error_class([f'Could not read workbook: {exc}']) from exc


def validation_messages(exc: ValidationError) -> str:
    if hasattr(exc, 'message_dict'):
        return '; '.join(f'{field}: {", ".join(messages)}' for field, messages in exc.message_dict.items())

    return '; '.join(exc.messages)


def workbook_response(workbook, filename, *, close=False):
    output = BytesIO()
    workbook.save(output)

    if close:
        workbook.close()

    response = HttpResponse(
        output.getvalue(),
        content_type='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    )
    response['Content-Disposition'] = f'attachment; filename="{filename}"'

    return response
