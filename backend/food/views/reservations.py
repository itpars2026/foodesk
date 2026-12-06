from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from django.conf import settings
from django.http import Http404
from django.utils.dateparse import parse_date

from typing import ClassVar

from core.permissions import (
    HasChangedInitialPassword,
)
from food.history_excel import export_full_history
from food.models import Reservation
from food.serializers import (
    ReservationBatchInputSerializer,
    ReservationRevisionInputSerializer,
    ReservationSerializer,
    WeeklyMenuSerializer,
)
from food.services import create_reservations, revise_reservation, weekly_menus
from food.wallet import current_month_wallet


class ReservationViewSet(viewsets.ModelViewSet):
    http_method_names: ClassVar[list] = ['get', 'post', 'patch', 'head', 'options']
    permission_classes: ClassVar[list] = [IsAuthenticated, HasChangedInitialPassword]
    queryset = Reservation.objects.none()
    serializer_class = ReservationSerializer

    def get_queryset(self):
        return (
            Reservation.objects.filter(user=self.request.user)
            .select_related('menu__food', 'menu__category', 'user')
            .prefetch_related(
                'items__side',
                'items__drink',
                'items__side_items__side',
                'items__drink_items__drink',
            )
        )

    def create(self, request, *args, **kwargs):
        input_serializer = ReservationBatchInputSerializer(data=request.data)
        input_serializer.is_valid(raise_exception=True)
        reservations = create_reservations(
            request.user,
            input_serializer.validated_data['reservations'],
            cutoff_hour=settings.RESERVATION_CUTOFF_HOUR,
        )
        return Response(
            self.get_serializer(reservations, many=True).data,
            status=status.HTTP_201_CREATED,
        )

    def partial_update(self, request, *args, **kwargs):
        reservation = self.get_object()
        input_serializer = ReservationRevisionInputSerializer(data=request.data, partial=True)
        input_serializer.is_valid(raise_exception=True)
        revise_reservation(
            reservation,
            input_serializer.validated_data,
            cutoff_hour=settings.RESERVATION_CUTOFF_HOUR,
        )
        return Response(self.get_serializer(self.get_object()).data)

    @action(detail=False, methods=['get'], url_path='wallet-summary')
    def wallet_summary(self, request):
        return Response(current_month_wallet(self.get_queryset()))

    @action(detail=False, methods=['get'], url_path='history-subsidies')
    def history_subsidies(self, request):
        if not settings.MONTHLY_SUBSIDY_ENABLED:
            raise Http404

        from core.models import Profile
        from food.history_subsidy import history_subsidy_statuses

        profile = Profile.objects.filter(user=request.user).first()

        if profile is None:
            raise ValidationError({'profile': 'پروفایل کاربر یافت نشد.'})

        reservations = list(self.get_queryset())
        statuses = history_subsidy_statuses(reservations, profile)

        return Response(
            {
                'months': [
                    {
                        'jalali_month': month,
                        'status': statuses[month],
                    }
                    for month in sorted(statuses, reverse=True)
                ]
            }
        )

    @action(detail=False, methods=['get'], url_path='history-export')
    def history_export(self, request):
        from core.models import Profile

        person_id = Profile.objects.filter(user=request.user).values_list('personnel_number', flat=True).first()

        if not person_id:
            raise ValidationError({'personnel_number': 'کد پرسنلی کاربر ثبت نشده است.'})

        return export_full_history(
            self.get_queryset(),
            str(person_id),
        )

    @action(detail=False, methods=['get'])
    def weekly(self, request):
        start_date = parse_date(request.query_params.get('start', ''))
        if start_date is None:
            raise ValidationError({'start': 'تاریخ شروع هفته با قالب YYYY-MM-DD الزامی است.'})
        menus = weekly_menus(request.user, start_date)
        return Response(WeeklyMenuSerializer(menus, many=True, context={'request': request}).data)

    @action(detail=False, methods=['get'], url_path='weekly-holidays')
    def weekly_holidays(self, request):
        from datetime import timedelta

        from food.models import Holiday

        start_date = parse_date(request.query_params.get('start', ''))

        if start_date is None:
            raise ValidationError({'start': 'تاریخ شروع هفته با قالب YYYY-MM-DD الزامی است.'})

        end_date = start_date + timedelta(days=5)

        holidays = (
            Holiday.objects.filter(date__range=(start_date, end_date), is_active=True)
            .order_by('date')
            .values('date', 'description')
        )

        return Response(
            [
                {
                    'date': holiday['date'].isoformat(),
                    'description': holiday['description'],
                }
                for holiday in holidays
            ]
        )

    @action(detail=True, methods=['post'])
    def cancel(self, request, pk=None):
        reservation = self.get_object()
        revise_reservation(
            reservation,
            {},
            cancelled=True,
            cutoff_hour=settings.RESERVATION_CUTOFF_HOUR,
        )
        return Response(self.get_serializer(self.get_object()).data)
