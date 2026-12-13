from django.conf import settings
from django.db.models import Prefetch

from collections import defaultdict

from openpyxl import Workbook

from common.datetime import local_now
from common.excel.workbook import workbook_response
from common.jalali import format_jalali_date
from food.excel.exports.daily_helpers import excel_personnel_number, format_sheet, key_sort, quantities, safe_label
from food.excel.exports.subsidy import write_subsidy_sheet
from food.menu_status import active_holiday_dates, menu_status_label
from food.models import Drink, Menu, MenuStatus, Reservation, ReservationItem, Side

PERSIAN_WEEKDAYS = ('دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه', 'شنبه', 'یکشنبه')


def get_catalog_columns():
    sides = list(Side.objects.order_by('pk').values_list('name', flat=True).distinct())
    drinks = list(Drink.objects.order_by('pk').values_list('name', flat=True).distinct())
    # Distinct by display name even on databases where name is not unique.
    sides = list(dict.fromkeys(sides))
    drinks = list(dict.fromkeys(drinks))
    return sides, drinks


def get_reservation_records(start_date, end_date, holiday_dates):
    current_items = (
        ReservationItem.objects.filter(is_current=True, is_cancelled=False)
        .select_related('building', 'side', 'drink')
        .prefetch_related('side_items__side', 'drink_items__drink')
    )
    reservations = (
        Reservation.objects.filter(
            menu__date__range=(start_date, end_date),
            status=Reservation.Status.RESERVED,
        )
        .select_related('menu__food', 'menu__category', 'user__profile__department')
        .prefetch_related(Prefetch('items', queryset=current_items, to_attr='export_current_items'))
    )
    reservations = reservations.exclude(menu__date__in=holiday_dates)

    records = []
    for reservation in reservations:
        profile = getattr(reservation.user, 'profile', None)
        personnel = profile.personnel_number if profile else reservation.user.username
        department = profile.department.number if profile and profile.department_id else ''
        for item in reservation.export_current_items:
            building = item.building_number_snapshot or (item.building.number if item.building_id else '')
            records.append(
                {
                    'date': reservation.menu.date,
                    'building': str(building),
                    'personnel': str(personnel),
                    'first_name': reservation.user.first_name,
                    'last_name': reservation.user.last_name,
                    'department': str(department),
                    'food': f'{reservation.menu.food.name} ({reservation.menu.category.name})',
                    'status': reservation.status,
                    'quantity': item.food_quantity,
                    'sides': quantities(item, 'side'),
                    'drinks': quantities(item, 'drink'),
                }
            )
    return records


def append_holiday_records(records, holiday_dates):
    holiday_menus = defaultdict(list)

    for menu in Menu.objects.filter(date__in=holiday_dates).select_related('food', 'category'):
        holiday_menus[menu.date].append(f'{menu.food.name} ({menu.category.name})')

    for day in sorted(holiday_dates):
        for food in holiday_menus.get(day, ['بدون منو']):
            records.append(
                {
                    'date': day,
                    'building': '',
                    'personnel': '',
                    'first_name': '',
                    'last_name': '',
                    'department': '',
                    'food': food,
                    'status': MenuStatus.HOLIDAY,
                    'quantity': 0,
                    'sides': {},
                    'drinks': {},
                }
            )


def write_details_sheet(details, records, sides, drinks):
    name_columns = ()

    if any(
        str(record.get('first_name') or '').strip() or str(record.get('last_name') or '').strip() for record in records
    ):
        name_columns = (
            ('first_name', 'نام'),
            ('last_name', 'نام خانوادگی'),
        )

    details.append(
        [
            'روز شمسی',
            'شماره ساختمان',
            'کد پرسنلی',
            'شماره دپارتمان',
            'نام غذا',
            'تعداد غذا',
            *map(safe_label, sides),
            *map(safe_label, drinks),
            'وضعیت رزرو',
            *(label for _, label in name_columns),
        ]
    )
    for r in records:
        details.append(
            [
                format_jalali_date(r['date']),
                r['building'],
                excel_personnel_number(r['personnel']),
                r['department'],
                safe_label(r['food']),
                r['quantity'],
                *(r['sides'].get(name, 0) for name in sides),
                *(r['drinks'].get(name, 0) for name in drinks),
                menu_status_label(r['status']),
                *(safe_label(r.get(field)) for field, _ in name_columns),
            ]
        )


def aggregate_records(records):
    order_counts = {}
    delivery_counts = {}
    for r in records:
        order_key = (r['date'], r['food'])
        delivery_key = (r['building'][:2], r['date'], r['food'])

        for target, key in ((order_counts, order_key), (delivery_counts, delivery_key)):
            if key not in target:
                target[key] = {
                    'food': 0,
                    'sides': defaultdict(int),
                    'drinks': defaultdict(int),
                    'status': r['status'],
                }
            target[key]['food'] += r['quantity']
            for name, amount in r['sides'].items():
                target[key]['sides'][name] += amount
            for name, amount in r['drinks'].items():
                target[key]['drinks'][name] += amount
    return order_counts, delivery_counts


def write_orders_sheet(orders, order_counts, sides, drinks):
    orders.append(
        [
            'تاریخ',
            'روز',
            'نوع غذا',
            'خروجی سفارش غذا',
            *map(safe_label, sides),
            *map(safe_label, drinks),
            'وضعیت رزرو',
        ]
    )
    for (day, food), totals in sorted(order_counts.items()):
        orders.append(
            [
                format_jalali_date(day),
                PERSIAN_WEEKDAYS[day.weekday()],
                safe_label(food),
                totals['food'],
                *(totals['sides'].get(name, 0) for name in sides),
                *(totals['drinks'].get(name, 0) for name in drinks),
                menu_status_label(totals['status']),
            ]
        )


def write_delivery_sheet(delivery, delivery_counts, sides, drinks):
    delivery.append(
        [
            'ساختمان',
            'تاریخ',
            'روز',
            'نوع غذا',
            'تعداد غذا',
            *map(safe_label, sides),
            *map(safe_label, drinks),
            'وضعیت رزرو',
        ]
    )
    for (building, day, food), totals in sorted(
        delivery_counts.items(), key=lambda item: (key_sort(item[0][0]), item[0][1], item[0][2])
    ):
        delivery.append(
            [
                building,
                format_jalali_date(day),
                PERSIAN_WEEKDAYS[day.weekday()],
                safe_label(food),
                totals['food'],
                *(totals['sides'].get(name, 0) for name in sides),
                *(totals['drinks'].get(name, 0) for name in drinks),
                menu_status_label(totals['status']),
            ]
        )


def daily_report_filename(start_date, end_date):
    start = format_jalali_date(start_date).replace('/', '')
    end = format_jalali_date(end_date).replace('/', '')
    timestamp = local_now().strftime('%H%M')
    return f'daily-report-{start}-{end}-{timestamp}.xlsx'


def export_daily_excel(start_date, end_date):
    """Export daily reservations, procurement and building delivery."""
    sides, drinks = get_catalog_columns()

    holiday_dates = active_holiday_dates(start_date, end_date)

    records = get_reservation_records(start_date, end_date, holiday_dates)

    append_holiday_records(records, holiday_dates)

    records.sort(
        key=lambda r: (
            r['date'],
            key_sort(r['building']),
            key_sort(r['personnel']),
            r['food'],
        )
    )

    workbook = Workbook()
    details = workbook.active
    details.title = 'جزئیات رزرو'
    orders = workbook.create_sheet('سفارش')
    delivery = workbook.create_sheet('تحویل ساختمان‌ها')

    write_details_sheet(details, records, sides, drinks)

    order_counts, delivery_counts = aggregate_records(records)

    write_orders_sheet(orders, order_counts, sides, drinks)
    write_delivery_sheet(delivery, delivery_counts, sides, drinks)

    if settings.MONTHLY_SUBSIDY_ENABLED:
        write_subsidy_sheet(workbook)

    format_sheet(details, text_columns=(1, 2, 4))
    format_sheet(orders, text_columns=(1,))
    format_sheet(delivery, text_columns=(1, 2))

    return workbook_response(
        workbook,
        daily_report_filename(start_date, end_date),
        close=True,
    )
