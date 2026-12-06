from rest_framework import viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from django.db.models import Prefetch
from django.utils.dateparse import parse_date

from typing import ClassVar

from core.permissions import (
    HasChangedInitialPassword,
    IsHRFoodViewerOrSuperAdmin,
)
from food.daily_excel import export_daily_excel
from food.models import Menu, Reservation, ReservationItem
from food.serializers import (
    DailyReportSerializer,
)


class DailyReportViewSet(viewsets.ViewSet):
    permission_classes: ClassVar[list] = [
        IsAuthenticated,
        HasChangedInitialPassword,
        IsHRFoodViewerOrSuperAdmin,
    ]
    queryset = Menu.objects.none()
    serializer_class = DailyReportSerializer

    def _report_data(self, request):
        start_date = parse_date(request.query_params.get('from', ''))
        end_date = parse_date(request.query_params.get('to', ''))
        if start_date is None or end_date is None:
            raise ValidationError({'date_range': 'پارامترهای from و to با قالب YYYY-MM-DD الزامی‌اند.'})
        if end_date < start_date:
            raise ValidationError({'to': 'تاریخ پایان نباید قبل از تاریخ شروع باشد.'})

        current_items = ReservationItem.objects.filter(
            is_current=True,
        ).prefetch_related(
            'side_items',
            'drink_items',
        )

        report_reservations = Reservation.objects.prefetch_related(
            Prefetch(
                'items',
                queryset=current_items,
                to_attr='report_current_items',
            ),
        )

        menus = (
            Menu.objects.filter(date__range=(start_date, end_date))
            .select_related('food', 'category')
            .prefetch_related(
                Prefetch(
                    'reservations',
                    queryset=report_reservations,
                    to_attr='report_reservations',
                ),
            )
            .order_by('date')
        )

        data = []

        for menu in menus:
            reserved_count = 0
            cancelled_count = 0
            food_quantity = 0
            total_toman = 0

            for reservation in menu.report_reservations:
                if reservation.status == Reservation.Status.CANCELLED:
                    cancelled_count += 1
                    continue

                if reservation.status != Reservation.Status.RESERVED:
                    continue

                reserved_count += 1

                for item in reservation.report_current_items:
                    if item.is_cancelled:
                        continue

                    food_quantity += item.food_quantity
                    total_toman += item.total_price

            data.append(
                {
                    'date': menu.date,
                    'food': menu.food.name,
                    'category': menu.category.name,
                    'reserved_count': reserved_count,
                    'cancelled_count': cancelled_count,
                    'food_quantity': food_quantity,
                    'total_toman': total_toman,
                }
            )

        return data

    def list(self, request):
        return Response(self._report_data(request))

    @action(detail=False, methods=['get'], url_path='buildings')
    def buildings(self, request):
        """Active reservations grouped by delivery building and menu day."""
        start_date = parse_date(request.query_params.get('from', ''))
        end_date = parse_date(request.query_params.get('to', ''))

        if start_date is None or end_date is None:
            raise ValidationError({'date_range': 'پارامترهای from و to با قالب YYYY-MM-DD الزامی‌اند.'})
        if end_date < start_date:
            raise ValidationError({'to': 'تاریخ پایان نباید قبل از تاریخ شروع باشد.'})

        items = ReservationItem.objects.filter(
            reservation__menu__date__range=(start_date, end_date),
            reservation__status=Reservation.Status.RESERVED,
            is_current=True,
            is_cancelled=False,
        ).select_related(
            'building',
            'reservation__menu__food',
            'reservation__menu__category',
        )

        grouped = {}

        for item in items:
            number = item.building_number_snapshot or (item.building.number if item.building_id else '')

            if not number:
                continue

            number = str(number)
            menu = item.reservation.menu

            building = grouped.setdefault(
                number,
                {
                    'building_number': number,
                    'reserved_count': 0,
                    'days': {},
                },
            )

            day_key = (menu.date, menu.category_id, menu.food.name)
            day = building['days'].setdefault(
                day_key,
                {
                    'date': menu.date.isoformat(),
                    'food': menu.food.name,
                    'category': menu.category.name,
                    'reserved_count': 0,
                    'food_quantity': 0,
                },
            )

            building['reserved_count'] += 1
            day['reserved_count'] += 1
            day['food_quantity'] += item.food_quantity

        def number_sort(value):
            return (0, int(value), value) if value.isdecimal() else (1, value)

        result = []

        for number in sorted(grouped, key=number_sort):
            building = grouped[number]
            result.append(
                {
                    'building_number': number,
                    'reserved_count': building['reserved_count'],
                    'days': [building['days'][key] for key in sorted(building['days'])],
                }
            )

        return Response({'buildings': result})

    @action(detail=False, methods=['get'], url_path='export')
    def export(self, request):
        """Export three Jalali XLSX sheets using dynamic catalog item columns."""
        start_date = parse_date(request.query_params.get('from', ''))
        end_date = parse_date(request.query_params.get('to', ''))
        if start_date is None or end_date is None:
            raise ValidationError({'date_range': 'پارامترهای from و to با قالب YYYY-MM-DD الزامی‌اند.'})
        if end_date < start_date:
            raise ValidationError({'to': 'تاریخ پایان نباید قبل از تاریخ شروع باشد.'})
        return export_daily_excel(start_date, end_date)
