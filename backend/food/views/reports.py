from rest_framework import viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from django.utils.dateparse import parse_date

from typing import ClassVar

from core.permissions import (
    HasChangedInitialPassword,
    IsHRFoodViewerOrSuperAdmin,
)
from food.excel.exports.daily import export_daily_excel
from food.models import Menu
from food.selectors.reports import (
    building_report_data,
    daily_report_data,
)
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

        return daily_report_data(start_date, end_date)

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

        return Response(
            {
                'buildings': building_report_data(start_date, end_date),
            }
        )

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
