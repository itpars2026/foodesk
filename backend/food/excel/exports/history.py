"""Export all user reservation snapshots to a Jalali XLSX workbook."""

from rest_framework.exceptions import ValidationError

from django.conf import settings
from django.db.models import Prefetch

import jdatetime
from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter

from common.excel.formatting import configure_sheet
from common.excel.security import escape_formula
from common.excel.workbook import workbook_response
from common.jalali import format_jalali_date
from food.models import Reservation
from food.selectors.reservations import history_revision_queryset


def safe_text(value):
    """Prevent spreadsheet formula interpretation of user-entered text."""
    return escape_formula(str(value) if value is not None else '')


def jalali_month(value):
    converted = jdatetime.date.fromgregorian(date=value)
    return f'{converted.year:04d}-{converted.month:02d}'


def style_sheet(sheet, widths):
    configure_sheet(sheet)

    for index, width in enumerate(widths, 1):
        sheet.column_dimensions[get_column_letter(index)].width = width

    for cell in sheet[1]:
        cell.font = Font(bold=True, color='FFFFFF')
        cell.fill = PatternFill('solid', fgColor='206C80')
        cell.alignment = Alignment(horizontal='center')

    for row in sheet.iter_rows(min_row=2):
        for cell in row:
            cell.alignment = Alignment(
                horizontal='right',
                vertical='center',
            )
            if isinstance(cell.value, int):
                cell.number_format = '#,##0'


def get_current_item(reservation):
    return next(
        (item for item in reservation.items.all() if item.is_current),
        None,
    )


def get_products(item, category):
    entries = item.side_items.all() if category == 'پیش‌غذا' else item.drink_items.all()

    products = [
        (
            entry.side.name if category == 'پیش‌غذا' else entry.drink.name,
            entry.quantity,
            entry.unit_price,
            entry.total_price,
        )
        for entry in entries
    ]

    if products:
        return products

    # Compatibility for historical single-selection records.
    if category == 'پیش‌غذا':
        name = item.side.name if item.side_id else None
        quantity = item.side_quantity
        amount = item.side_price
    else:
        name = item.drink.name if item.drink_id else None
        quantity = item.drink_quantity
        amount = item.drink_price

    if name and quantity > 0:
        return [(name, quantity, amount // quantity, amount)]

    return []


def building_snapshot(item):
    if item.building_number_snapshot:
        return safe_text(item.building_number_snapshot)
    if item.building_id is not None:
        return safe_text(item.building_id)
    return ''


def _get_reservations(queryset):
    reservations = list(
        queryset.select_related('menu__food', 'user')
        .prefetch_related(None)
        .prefetch_related(
            Prefetch(
                'items',
                queryset=history_revision_queryset(),
            ),
        )
        .order_by('-menu__date', '-pk')
    )

    if not reservations:
        raise ValidationError({'history': 'برای این کارمند هنوز سابقه رزروی وجود ندارد.'})
    return reservations


def _create_workbook():
    workbook = Workbook()
    summary = workbook.active
    summary.title = 'خلاصه ماهانه'
    details = workbook.create_sheet('جزئیات رزروها')
    versions = workbook.create_sheet('تاریخچه ویرایش‌ها')  # noqa: RUF001

    summary.append(
        [
            'ماه شمسی',
            'رزرو فعال',
            'رزرو لغوشده',
            'تعداد غذا',
            'مبلغ غذا (تومان)',
            'مبلغ پیش‌غذا (تومان)',
            'مبلغ نوشیدنی (تومان)',
            'جمع مخلفات (تومان)',
            'جمع کل (تومان)',
            *(['وضعیت سوبسید'] if settings.MONTHLY_SUBSIDY_ENABLED else []),
            'لغوشده به علت تعطیلی',
        ]
    )

    headers = [
        'تاریخ شمسی غذا',
        'شناسه رزرو',
        'نام غذا',
        'وضعیت رزرو',
        'شماره ساختمان',
        'دسته',
        'نام قلم',
        'تعداد',
        'قیمت واحد (تومان)',
        'مبلغ قلم (تومان)',
        'جمع رزرو (تومان)',
    ]
    details.append([*headers, 'علت لغو'])

    versions.append(
        [
            *headers[:2],
            'شناسه نسخه',
            'تاریخ ثبت نسخه',
            *headers[2:],
            'نسخه فعلی',
            'نسخه لغوشده',
            'علت لغو',
        ]
    )
    return workbook, summary, details, versions


def _update_monthly_totals(monthly, month, reservation, current):
    if month not in monthly:
        monthly[month] = {
            'active': 0,
            'cancelled': 0,
            'holiday_cancelled': 0,
            'food_count': 0,
            'food_amount': 0,
            'side_amount': 0,
            'drink_amount': 0,
            'total': 0,
        }

    totals = monthly[month]
    active = reservation.status == Reservation.Status.RESERVED and current is not None and not current.is_cancelled

    if not active:
        totals['cancelled'] += 1

        if current is not None and current.is_cancelled and current.cancelled_by_holiday_id is not None:
            totals['holiday_cancelled'] += 1
    else:
        totals['active'] += 1
        totals['food_count'] += current.food_quantity
        totals['food_amount'] += current.food_price * current.food_quantity
        totals['side_amount'] += sum(product[3] for product in get_products(current, 'پیش‌غذا'))
        totals['drink_amount'] += sum(product[3] for product in get_products(current, 'نوشیدنی'))
        totals['total'] += current.total_price
    return active


def _item_rows(item, is_active, date_text, reservation):
    building = building_snapshot(item)
    status_text = (
        'لغوشده'
        if item.is_cancelled or (item.is_current and reservation.status == 'can')
        else 'فعال'
        if is_active
        else 'نسخه پیشین'
    )
    total = item.total_price if is_active else 0

    cancellation_reason = ''
    if item.is_cancelled:
        cancellation_reason = 'تعطیل سازمانی' if item.cancelled_by_holiday_id is not None else 'علت ثبت نشده'

    base = [
        date_text,
        reservation.pk,
        safe_text(reservation.menu.food.name),
        status_text,
        building,
    ]

    if item.is_cancelled:
        return [
            [
                *base,
                'وضعیت',
                'لغو رزرو',
                0,
                0,
                0,
                0,
                cancellation_reason,
            ]
        ]

    rows = [
        [
            *base,
            'غذای اصلی',
            safe_text(reservation.menu.food.name),
            item.food_quantity,
            item.food_price,
            item.food_price * item.food_quantity,
            total,
            cancellation_reason,
        ]
    ]

    for category in ('پیش‌غذا', 'نوشیدنی'):
        for name, qty, unit, amount in get_products(item, category):
            rows.append(
                [
                    *base,
                    category,
                    safe_text(name),
                    qty,
                    unit,
                    amount,
                    total,
                    cancellation_reason,
                ]
            )

    return rows


def _write_history_rows(versions, reservation, active, date_text):
    historical_items = sorted(
        reservation.items.all(),
        key=lambda item: (item.datetime_created, item.pk),
        reverse=True,
    )

    for item in historical_items:
        for row in _item_rows(
            item,
            item.is_current and not item.is_cancelled and active,
            date_text,
            reservation,
        ):
            versions.append(
                [
                    row[0],
                    row[1],
                    item.pk,
                    jdatetime.datetime.fromgregorian(datetime=item.datetime_created).strftime('%Y/%m/%d %H:%M:%S'),
                    *row[2:-1],
                    'بله' if item.is_current else 'خیر',
                    'بله' if item.is_cancelled else 'خیر',
                    row[-1],
                ]
            )


def _write_reservations(reservations, details, versions):
    monthly = {}

    for reservation in reservations:
        current = get_current_item(reservation)
        month = jalali_month(reservation.menu.date)
        date_text = format_jalali_date(reservation.menu.date)

        active = _update_monthly_totals(monthly, month, reservation, current)

        if current is not None:
            for row in _item_rows(current, active, date_text, reservation):
                details.append(row)

        _write_history_rows(versions, reservation, active, date_text)

    return monthly


def _get_subsidy_statuses(reservations):
    subsidy_statuses = {}

    if settings.MONTHLY_SUBSIDY_ENABLED:
        from core.models import Profile
        from food.selectors.history import history_subsidy_statuses

        profile = Profile.objects.filter(user=reservations[0].user).first()

        if profile is None:
            raise ValidationError({'profile': 'پروفایل کاربر یافت نشد.'})

        subsidy_statuses = history_subsidy_statuses(reservations, profile)
    return subsidy_statuses


def _write_summary(summary, monthly, subsidy_statuses):
    for month in sorted(monthly, reverse=True):
        totals = monthly[month]
        summary.append(
            [
                month.replace('-', '/'),
                totals['active'],
                totals['cancelled'],
                totals['food_count'],
                totals['food_amount'],
                totals['side_amount'],
                totals['drink_amount'],
                totals['side_amount'] + totals['drink_amount'],
                totals['total'],
                *([subsidy_statuses[month]] if settings.MONTHLY_SUBSIDY_ENABLED else []),
                totals['holiday_cancelled'],
            ]
        )


def _format_workbook(summary, details, versions):
    style_sheet(
        summary,
        [18, 18, 18, 18, 25, 26, 26, 26, 25] + ([22] if settings.MONTHLY_SUBSIDY_ENABLED else []) + [26],
    )
    style_sheet(
        details,
        [18, 16, 27, 19, 20, 18, 27, 13, 25, 25, 25, 24],
    )
    style_sheet(
        versions,
        [18, 16, 17, 23, 27, 19, 20, 18, 27, 13, 25, 25, 25, 17, 17, 24],
    )


def export_full_history(queryset, person_id):
    """Export an already user-scoped queryset. No payment status is inferred."""
    reservations = _get_reservations(queryset)

    last_month = jalali_month(reservations[0].menu.date)
    filename = f'{person_id}-{last_month}.xlsx'

    workbook, summary, details, versions = _create_workbook()

    monthly = _write_reservations(reservations, details, versions)

    subsidy_statuses = _get_subsidy_statuses(reservations)

    _write_summary(summary, monthly, subsidy_statuses)

    employee = reservations[0].user

    identity_columns = ()

    if str(employee.first_name or '').strip() or str(employee.last_name or '').strip():
        identity_columns = (
            ('نام', safe_text(employee.first_name), 23),
            ('نام خانوادگی', safe_text(employee.last_name), 25),
        )

    for sheet in (summary, details, versions):
        first_column = sheet.max_column + 1

        for offset, (label, value, width) in enumerate(identity_columns):
            column = first_column + offset

            sheet.cell(
                row=1,
                column=column,
                value=label,
            )

            for row_number in range(2, sheet.max_row + 1):
                cell = sheet.cell(
                    row=row_number,
                    column=column,
                    value=value,
                )
                cell.number_format = '@'

            sheet.column_dimensions[get_column_letter(column)].width = width

    _format_workbook(summary, details, versions)

    return workbook_response(workbook, filename)
