from drf_spectacular.utils import OpenApiParameter, extend_schema, inline_serializer
from rest_framework import mixins, serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from django.conf import settings
from django.db import IntegrityError
from django.db.models import Prefetch
from django.http import Http404
from django.utils.dateparse import parse_date

from typing import ClassVar

from core.permissions import (
    HasChangedInitialPassword,
    IsCatalogReaderOrManager,
    IsHRFoodOrSuperAdmin,
    IsHRFoodViewerOrSuperAdmin,
)
from food.daily_excel import export_daily_excel
from food.history_excel import export_full_history
from food.models import Drink, Food, Holiday, Menu, MenuCategory, Reservation, ReservationItem, Side
from food.paginations import HolidayPagination
from food.serializers import (
    DailyReportSerializer,
    DrinkSerializer,
    FoodSerializer,
    MenuCategorySerializer,
    MenuSerializer,
    ReservationBatchInputSerializer,
    ReservationRevisionInputSerializer,
    ReservationSerializer,
    SideSerializer,
    WeeklyMenuSerializer,
)
from food.services import create_reservations, revise_reservation, weekly_menus
from food.wallet import current_month_wallet


class CatalogViewSet(
    mixins.CreateModelMixin,
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    mixins.UpdateModelMixin,
    viewsets.GenericViewSet,
):
    http_method_names: ClassVar[list] = ['get', 'post', 'patch', 'head', 'options']
    permission_classes: ClassVar[list] = [
        IsAuthenticated,
        HasChangedInitialPassword,
        IsCatalogReaderOrManager,
    ]


class FoodViewSet(CatalogViewSet):
    queryset = Food.objects.all()
    serializer_class = FoodSerializer


class SideViewSet(CatalogViewSet):
    queryset = Side.objects.all()
    serializer_class = SideSerializer


class DrinkViewSet(CatalogViewSet):
    queryset = Drink.objects.all()
    serializer_class = DrinkSerializer


class MenuCategoryViewSet(viewsets.ReadOnlyModelViewSet):
    permission_classes: ClassVar[list] = [IsAuthenticated, HasChangedInitialPassword]
    queryset = MenuCategory.objects.filter(is_active=True).order_by('sort_order', 'id')
    serializer_class = MenuCategorySerializer


class HolidayInputSerializer(serializers.Serializer):
    date = serializers.DateField()
    description = serializers.CharField(max_length=255, allow_blank=False)

    def validate_date(self, value):
        from django.utils import timezone

        if value > timezone.localdate():
            raise serializers.ValidationError('ثبت تعطیلی برای تاریخ آینده مجاز نیست.')

        return value


def serialize_holiday(holiday):
    def serialize_user(user):
        if user is None:
            return None

        return {
            'id': user.pk,
            'username': user.username,
            'full_name': user.get_full_name() or user.username,
        }

    return {
        'id': holiday.pk,
        'date': holiday.date.isoformat(),
        'description': holiday.description,
        'is_active': holiday.is_active,
        'created_by': serialize_user(holiday.created_by),
        'cancelled_by': serialize_user(holiday.cancelled_by),
        'cancelled_at': holiday.cancelled_at.isoformat() if holiday.cancelled_at is not None else None,
    }


class HolidayUserSerializer(serializers.Serializer):
    id = serializers.IntegerField()
    username = serializers.CharField()
    full_name = serializers.CharField()


class HolidayOutputSerializer(serializers.Serializer):
    id = serializers.IntegerField()
    date = serializers.DateField()
    description = serializers.CharField()
    is_active = serializers.BooleanField()
    created_by = HolidayUserSerializer(allow_null=True)
    cancelled_by = HolidayUserSerializer(allow_null=True)
    cancelled_at = serializers.DateTimeField(allow_null=True)


class HolidayPreviewSerializer(serializers.Serializer):
    date = serializers.DateField()
    is_holiday = serializers.BooleanField()
    reservation_count = serializers.IntegerField()
    affected_users = serializers.IntegerField()
    total_toman = serializers.IntegerField()


class HolidayCancelPreviewSerializer(serializers.Serializer):
    id = serializers.IntegerField()
    date = serializers.DateField()
    reservation_count = serializers.IntegerField()
    affected_users = serializers.IntegerField()
    total_toman = serializers.IntegerField()


class HolidayCancelOutputSerializer(serializers.Serializer):
    id = serializers.IntegerField()
    is_active = serializers.BooleanField()
    restored_count = serializers.IntegerField()


class MenuViewSet(CatalogViewSet):
    queryset = Menu.objects.select_related('food', 'category').all()
    serializer_class = MenuSerializer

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
                raise ValidationError(
                    {'status': 'وضعیت تعطیلی نامعتبر است.'}
                )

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

            return paginator.get_paginated_response(
                [serialize_holiday(holiday) for holiday in page]
            )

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
