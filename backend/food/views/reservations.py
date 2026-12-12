from drf_spectacular.utils import extend_schema
from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from django.conf import settings
from django.db import transaction
from django.http import Http404
from django.utils.dateparse import parse_date

from typing import ClassVar

from core.models import CustomUser
from core.permissions import (
    HasChangedInitialPassword,
)
from food.excel.exports.history import export_full_history
from food.models import Reservation
from food.permissions import CanModifyOwnReservations
from food.selectors.holidays import weekly_holidays
from food.selectors.menus import (
    monthly_reservation_pricing,
    weekly_menus,
    weekly_reservation_windows,
)
from food.selectors.reservations import (
    created_reservations_for_response,
    user_reservation_history,
    user_reservations,
)
from food.selectors.wallet import current_month_wallet
from food.serializers import (
    ReservationBatchInputSerializer,
    ReservationRevisionInputSerializer,
    ReservationSerializer,
    WeeklyMenuSerializer,
)
from food.serializers.weekly import (
    MonthlyReservationPricingQuerySerializer,
    MonthlyReservationPricingSerializer,
)
from food.services import create_reservations, revise_reservation


class ReservationViewSet(viewsets.ModelViewSet):
    http_method_names: ClassVar[list] = ['get', 'post', 'patch', 'head', 'options']
    permission_classes: ClassVar[list] = [
        IsAuthenticated,
        HasChangedInitialPassword,
        CanModifyOwnReservations,
    ]
    queryset = Reservation.objects.none()
    serializer_class = ReservationSerializer

    def get_queryset(self):
        if self.action in ('list', 'retrieve'):
            return user_reservation_history(self.request.user)
        return user_reservations(self.request.user)

    @staticmethod
    def _lock_authorized_user(request):
        """Revalidate authorization inside the write transaction."""

        authenticated_user = request.user

        try:
            user = CustomUser.objects.select_for_update(
                no_key=True,
            ).get(pk=authenticated_user.pk)

        except CustomUser.DoesNotExist as exc:
            raise PermissionDenied(
                'Your authentication state has changed. Sign in again.',
            ) from exc

        if user.auth_version != authenticated_user.auth_version or user.password != authenticated_user.password:
            raise PermissionDenied(
                'Your authentication state has changed. Sign in again.',
            )

        if not CanModifyOwnReservations.can_modify(user):
            raise PermissionDenied(
                CanModifyOwnReservations.message,
            )

        return user

    @transaction.atomic
    def create(self, request, *args, **kwargs):
        user = self._lock_authorized_user(request)
        input_serializer = ReservationBatchInputSerializer(data=request.data)
        input_serializer.is_valid(raise_exception=True)
        reservations = create_reservations(
            user,
            input_serializer.validated_data['reservations'],
            cutoff_hour=settings.RESERVATION_CUTOFF_HOUR,
        )
        response_reservations = created_reservations_for_response(
            user,
            reservations,
        )
        return Response(
            self.get_serializer(response_reservations, many=True).data,
            status=status.HTTP_201_CREATED,
        )

    @transaction.atomic
    def partial_update(self, request, *args, **kwargs):
        self._lock_authorized_user(request)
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
        from food.selectors.history import history_subsidy_statuses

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
        menus = list(weekly_menus(request.user, start_date))
        can_modify = CanModifyOwnReservations.can_modify(request.user)

        windows = (
            weekly_reservation_windows(
                menus,
                settings.RESERVATION_CUTOFF_HOUR,
            )
            if can_modify
            else {}
        )
        return Response(
            WeeklyMenuSerializer(
                menus,
                many=True,
                context={
                    'request': request,
                    'weekly_reservation_windows': windows,
                    'can_modify_reservations': can_modify,
                },
            ).data
        )

    @extend_schema(
        parameters=[MonthlyReservationPricingQuerySerializer],
        responses=MonthlyReservationPricingSerializer,
    )
    @action(detail=False, methods=['get'], url_path='monthly-pricing')
    def monthly_pricing(self, request):
        query = MonthlyReservationPricingQuerySerializer(
            data=request.query_params,
        )
        query.is_valid(raise_exception=True)

        prices = monthly_reservation_pricing(
            **query.validated_data,
        )

        return Response(
            MonthlyReservationPricingSerializer(prices).data,
        )

    @action(detail=False, methods=['get'], url_path='weekly-holidays')
    def weekly_holidays(self, request):
        start_date = parse_date(request.query_params.get('start', ''))

        if start_date is None:
            raise ValidationError({'start': 'تاریخ شروع هفته با قالب YYYY-MM-DD الزامی است.'})

        holidays = weekly_holidays(start_date)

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
    @transaction.atomic
    def cancel(self, request, pk=None):
        self._lock_authorized_user(request)
        reservation = self.get_object()
        revise_reservation(
            reservation,
            {},
            cancelled=True,
            cutoff_hour=settings.RESERVATION_CUTOFF_HOUR,
        )
        return Response(self.get_serializer(self.get_object()).data)
