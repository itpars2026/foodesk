from drf_spectacular.utils import OpenApiParameter, extend_schema, inline_serializer
from rest_framework import serializers, status
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from django.db import IntegrityError

from typing import ClassVar

from core.permissions import (
    HasChangedInitialPassword,
    IsHRFoodOrSuperAdmin,
)
from food.models import Holiday, Reservation
from food.paginations import HolidayPagination
from food.serializers.holidays import (
    HolidayCancelOutputSerializer,
    HolidayCancelPreviewSerializer,
    HolidayInputSerializer,
    HolidayOutputSerializer,
    HolidayPreviewSerializer,
    serialize_holiday,
)


class HolidayActionsMixin:
    holiday_permissions: ClassVar[list] = [
        IsAuthenticated,
        HasChangedInitialPassword,
        IsHRFoodOrSuperAdmin,
    ]

    @extend_schema(
        methods=['GET'],
        parameters=[
            OpenApiParameter(
                name='status',
                type=str,
                enum=['all', 'active', 'cancelled'],
                default='all',
            ),
            OpenApiParameter(
                name='page',
                type=int,
                default=1,
            ),
        ],
        responses=inline_serializer(
            name='PaginatedHolidayResponse',
            fields={
                'count': serializers.IntegerField(),
                'next': serializers.URLField(allow_null=True),
                'previous': serializers.URLField(allow_null=True),
                'results': HolidayOutputSerializer(many=True),
            },
        ),
    )
    @extend_schema(
        methods=['POST'],
        request=HolidayInputSerializer,
        responses={201: HolidayOutputSerializer},
    )
    @action(
        detail=False,
        methods=['get', 'post'],
        url_path='holidays',
        permission_classes=holiday_permissions,
    )
    def holidays(self, request):
        if request.method == 'GET':
            holiday_status = request.query_params.get('status', 'all')

            if holiday_status not in ('all', 'active', 'cancelled'):
                raise ValidationError({'status': 'وضعیت تعطیلی نامعتبر است.'})

            queryset = Holiday.objects.select_related(
                'created_by',
                'cancelled_by',
            ).order_by('-date', '-pk')

            if holiday_status == 'active':
                queryset = queryset.filter(is_active=True)
            elif holiday_status == 'cancelled':
                queryset = queryset.filter(is_active=False)

            paginator = HolidayPagination()
            page = paginator.paginate_queryset(queryset, request)

            return paginator.get_paginated_response([serialize_holiday(holiday) for holiday in page])

        serializer = HolidayInputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        day = serializer.validated_data['date']

        if Holiday.objects.filter(date=day, is_active=True).exists():
            raise ValidationError({'date': 'برای این تاریخ قبلاً تعطیلی ثبت شده است.'})

        try:
            holiday = Holiday.objects.create(
                **serializer.validated_data,
                created_by=request.user,
            )
        except IntegrityError as exc:
            cause = exc.__cause__
            if (
                getattr(cause, 'sqlstate', None) == '23505'
                and getattr(
                    getattr(cause, 'diag', None),
                    'constraint_name',
                    None,
                )
                == 'unique_active_holiday_date'
            ):
                raise ValidationError({'date': 'برای این تاریخ قبلاً تعطیلی ثبت شده است.'}) from exc
            raise

        return Response(
            serialize_holiday(holiday),
            status=status.HTTP_201_CREATED,
        )

    @extend_schema(
        parameters=[
            OpenApiParameter(
                name='date',
                type={'type': 'string', 'format': 'date'},
                required=True,
            ),
        ],
        responses={200: HolidayPreviewSerializer},
    )
    @action(
        detail=False,
        methods=['get'],
        url_path='holidays/preview',
        permission_classes=holiday_permissions,
    )
    def holiday_preview(self, request):
        # The date is validated with the same DRF field used for creation.
        date_serializer = HolidayInputSerializer(
            data={
                'date': request.query_params.get('date'),
                'description': 'preview',
            }
        )
        date_serializer.is_valid(raise_exception=True)
        day = date_serializer.validated_data['date']

        reservations = Reservation.objects.filter(
            menu__date=day,
            status=Reservation.Status.RESERVED,
        ).select_related('menu__food')

        return Response(
            {
                'date': day.isoformat(),
                'is_holiday': Holiday.objects.filter(date=day, is_active=True).exists(),
                'reservation_count': reservations.count(),
                'affected_users': reservations.values('user_id').distinct().count(),
                'total_toman': sum(reservation.total_price for reservation in reservations),
            }
        )

    @extend_schema(
        responses={200: HolidayCancelPreviewSerializer},
    )
    @action(
        detail=False,
        methods=['get'],
        url_path=r'holidays/(?P<holiday_id>[0-9]+)/cancel-preview',
        permission_classes=holiday_permissions,
    )
    def cancel_holiday_preview(self, request, holiday_id=None):
        from django.shortcuts import get_object_or_404
        from django.utils import timezone

        from food.models import ReservationItem

        holiday = get_object_or_404(Holiday, pk=holiday_id)

        if not holiday.is_active:
            raise ValidationError('این تعطیلی قبلاً لغو شده است.')

        if holiday.date >= timezone.localdate():
            raise ValidationError('لغو تعطیلی فقط برای تاریخ‌های گذشته مجاز است.')

        items = (
            ReservationItem.objects.filter(
                reservation__menu__date=holiday.date,
                reservation__status=Reservation.Status.CANCELLED,
                is_current=True,
                is_cancelled=True,
                cancelled_by_holiday_id=holiday.pk,
            )
            .select_related('reservation')
            .prefetch_related('side_items', 'drink_items')
        )

        reservation_count = 0
        user_ids = set()
        total_toman = 0

        for item in items:
            reservation_count += 1
            user_ids.add(item.reservation.user_id)

            total_toman += item.food_price * item.food_quantity
            total_toman += sum(row.quantity * row.unit_price for row in item.side_items.all())
            total_toman += sum(row.quantity * row.unit_price for row in item.drink_items.all())

        return Response(
            {
                'id': holiday.pk,
                'date': holiday.date.isoformat(),
                'reservation_count': reservation_count,
                'affected_users': len(user_ids),
                'total_toman': total_toman,
            }
        )

    @extend_schema(
        request=None,
        responses={200: HolidayCancelOutputSerializer},
    )
    @action(
        detail=False,
        methods=['post'],
        url_path=r'holidays/(?P<holiday_id>[0-9]+)/cancel',
        permission_classes=holiday_permissions,
    )
    def cancel_holiday(self, request, holiday_id=None):
        from django.shortcuts import get_object_or_404

        from food.services import restore_reservations_for_cancelled_holiday

        holiday = get_object_or_404(Holiday, pk=holiday_id)

        restored_count = restore_reservations_for_cancelled_holiday(
            holiday.pk,
            cancelled_by=request.user,
        )

        return Response(
            {
                'id': holiday.pk,
                'is_active': False,
                'restored_count': restored_count,
            }
        )
