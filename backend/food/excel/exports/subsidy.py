from django.db.models import Q

from collections import defaultdict

import jdatetime

from common.datetime import local_now
from common.jalali import jalali_month_bounds, jalali_month_index
from core.models import MonthlySubsidyPreference, Profile
from core.roles import EMPLOYEE_ROLE, HR_FOOD_ROLE, VIEWER_ROLE
from core.services.subsidies import subsidy_deadline
from food.excel.exports.daily_helpers import excel_personnel_number, format_sheet, key_sort, safe_label
from food.models import Reservation


def _latest_locked_month():
    now = local_now()
    today = jdatetime.date.fromgregorian(date=now.date())

    latest_year, latest_month = today.year, today.month
    if now < subsidy_deadline(latest_year, latest_month):
        if latest_month == 1:
            latest_year, latest_month = latest_year - 1, 12
        else:
            latest_month -= 1
    return latest_year, latest_month


def _employees():
    profiles = Profile.objects.filter(user__is_superuser=False)

    regular_user_ids = set(
        profiles.filter(
            user__is_active=True,
        )
        .exclude(
            Q(user__groups__name=VIEWER_ROLE) & ~Q(user__groups__name__in=(EMPLOYEE_ROLE, HR_FOOD_ROLE)),
        )
        .values_list('user_id', flat=True)
        .distinct(),
    )

    employees = list(
        profiles.values_list(
            'pk',
            'personnel_number',
            'user_id',
            'user__first_name',
            'user__last_name',
        ),
    )
    employees.sort(key=lambda row: key_sort(row[1]))

    profile_ids = [profile_id for profile_id, _, _, _, _ in employees]
    user_ids = [user_id for _, _, user_id, _, _ in employees]

    return employees, profile_ids, user_ids, regular_user_ids


def _preferences(profile_ids, latest_year, latest_index, eligible_profiles):
    preferences = {}
    historical_months = set()

    for profile_id, year, month, enabled in (
        MonthlySubsidyPreference.objects.filter(
            profile_id__in=profile_ids,
            jalali_year__lte=latest_year,
        )
        .values_list(
            'profile_id',
            'jalali_year',
            'jalali_month',
            'receive_subsidy',
        )
        .iterator()
    ):
        index = jalali_month_index(year, month)
        if index <= latest_index:
            preferences[(profile_id, year, month)] = enabled
            if profile_id in eligible_profiles:
                historical_months.add(index)
    return preferences, historical_months


def _ordered_users(user_ids, latest_day, historical_months):
    ordered_users_by_month = defaultdict(set)

    reservation_rows = (
        Reservation.objects.filter(
            user_id__in=user_ids,
            status=Reservation.Status.RESERVED,
            menu__date__lte=latest_day,
            items__is_current=True,
            items__is_cancelled=False,
        )
        .values_list('user_id', 'menu__date')
        .distinct()
    )

    for user_id, service_date in reservation_rows.iterator():
        jalali_date = jdatetime.date.fromgregorian(
            date=service_date,
        )
        year, month = jalali_date.year, jalali_date.month
        index = jalali_month_index(year, month)

        historical_months.add(index)
        ordered_users_by_month[(year, month)].add(user_id)
    return ordered_users_by_month


def _write_rows(subsidy_sheet, latest_index, employees, data, regular_user_ids):
    preferences, historical_months, ordered_users_by_month = data

    show_names = False

    if historical_months:
        first_index = min(historical_months)

        for index in range(latest_index, first_index - 1, -1):
            year, month_zero = divmod(index, 12)
            month = month_zero + 1

            ordered_user_ids = ordered_users_by_month.get((year, month), set())

            for profile_id, personnel, user_id, first_name, last_name in employees:
                if user_id not in regular_user_ids and user_id not in ordered_user_ids:
                    continue

                if user_id not in ordered_user_ids:
                    status = 'بدون سفارش'
                elif preferences.get((profile_id, year, month), True):
                    status = 'دریافت یارانه'
                else:
                    status = 'پرداخت آزاد'

                show_names |= bool(str(first_name or '').strip() or str(last_name or '').strip())

                subsidy_sheet.append(
                    [
                        excel_personnel_number(personnel),
                        f'{year:04d}/{month:02d}',
                        status,
                        safe_label(first_name),
                        safe_label(last_name),
                    ]
                )

    if show_names:
        subsidy_sheet.cell(row=1, column=4, value='نام')
        subsidy_sheet.cell(row=1, column=5, value='نام خانوادگی')
    else:
        subsidy_sheet.delete_cols(4, amount=2)


def write_subsidy_sheet(workbook):
    subsidy_sheet = workbook.create_sheet('وضعیت سوبسید')
    # Subsidy sheet: all historical Jalali months through the latest
    # locked month, including months without reservations.
    subsidy_sheet.append(
        [
            'کد پرسنلی',
            'ماه شمسی',
            'وضعیت سوبسید',
        ]
    )

    latest_year, latest_month = _latest_locked_month()

    latest_index = jalali_month_index(latest_year, latest_month)
    _, latest_day = jalali_month_bounds(latest_year, latest_month)

    employees, profile_ids, user_ids, regular_user_ids = _employees()

    eligible_profiles = {profile_id for profile_id, _, user_id, _, _ in employees if user_id in regular_user_ids}

    preferences, historical_months = _preferences(
        profile_ids,
        latest_year,
        latest_index,
        eligible_profiles,
    )

    ordered_users_by_month = _ordered_users(user_ids, latest_day, historical_months)

    _write_rows(
        subsidy_sheet,
        latest_index,
        employees,
        (preferences, historical_months, ordered_users_by_month),
        regular_user_ids,
    )

    format_sheet(subsidy_sheet, text_columns=(2,))
