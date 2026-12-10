"""Management endpoints for independent monthly pricing periods."""

from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import extend_schema
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.pagination import PageNumberPagination
from rest_framework.parsers import MultiPartParser
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from django.conf import settings
from django.core import signing
from django.http import FileResponse

from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import ClassVar
from zipfile import BadZipFile, ZipFile

from core.permissions import HasChangedInitialPassword
from food.excel.imports.menus import (
    MenuWorkbookPriceConflict,
    MenuWorkbookValidationError,
    import_monthly_menu,
)
from food.models import PricingPeriod
from food.permissions import IsMonthlyPricingAuthorized
from food.selectors.monthly_pricing import (
    pricing_period_audit,
    pricing_period_details,
    pricing_periods,
)
from food.serializers.monthly_pricing import (
    MonthlyWorkbookImportSerializer,
    MonthlyWorkbookResultSerializer,
    MonthlyWorkbookUploadSerializer,
    PricingAuditLogSerializer,
    PricingOperationResultSerializer,
    PricingPeriodCreateSerializer,
    PricingPeriodDetailSerializer,
    PricingPeriodSerializer,
    PricingPeriodUnlockSerializer,
    PricingPeriodUpdateSerializer,
)
from food.services.monthly_pricing import MonthlyPricingService

WORKBOOK_PREVIEW_SALT = 'food.monthly-workbook.preview.v1'
WORKBOOK_PREVIEW_MAX_AGE = 15 * 60


class MonthlyPricingViewSet(
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    viewsets.GenericViewSet,
):
    queryset = PricingPeriod.objects.none()

    serializer_class = PricingPeriodSerializer

    permission_classes: ClassVar[list] = [
        IsAuthenticated,
        HasChangedInitialPassword,
        IsMonthlyPricingAuthorized,
    ]

    http_method_names: ClassVar[list] = [
        'get',
        'post',
        'patch',
        'head',
        'options',
    ]

    lookup_value_regex = r'[0-9]+'

    pagination_class = None

    def get_queryset(self):
        if self.action == 'retrieve':
            return pricing_period_details()

        return pricing_periods()

    def get_serializer_class(self):
        serializers_by_action = {
            'retrieve': PricingPeriodDetailSerializer,
            'create': PricingPeriodCreateSerializer,
            'prices': PricingPeriodUpdateSerializer,
            'unlock': PricingPeriodUnlockSerializer,
            'audit': PricingAuditLogSerializer,
            'import_preview': MonthlyWorkbookUploadSerializer,
            'import_workbook': MonthlyWorkbookImportSerializer,
        }

        return serializers_by_action.get(
            self.action,
            PricingPeriodSerializer,
        )

    @staticmethod
    def _operation_response(period, *, response_status=status.HTTP_200_OK):
        return Response(
            PricingOperationResultSerializer(period).data,
            status=response_status,
        )

    @extend_schema(
        request=PricingPeriodCreateSerializer,
        responses={201: PricingOperationResultSerializer},
    )
    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        period = MonthlyPricingService.create_period(
            actor=request.user,
            **serializer.validated_data,
        )

        return self._operation_response(
            period,
            response_status=status.HTTP_201_CREATED,
        )

    @extend_schema(
        request=PricingPeriodUpdateSerializer,
        responses=PricingOperationResultSerializer,
    )
    @action(detail=True, methods=['patch'])
    def prices(self, request, pk=None):
        period = self.get_object()

        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        result = MonthlyPricingService.set_prices(
            period_id=period.pk,
            actor=request.user,
            **serializer.validated_data,
        )

        return self._operation_response(result)

    @extend_schema(
        request=None,
        responses=PricingOperationResultSerializer,
    )
    @action(
        detail=True,
        methods=['post'],
        url_path='copy-catalog',
    )
    def copy_catalog(self, request, pk=None):
        period = self.get_object()

        result = MonthlyPricingService.copy_catalog(
            period_id=period.pk,
            actor=request.user,
        )

        return self._operation_response(result)

    @extend_schema(
        request=None,
        responses=PricingOperationResultSerializer,
    )
    @action(
        detail=True,
        methods=['post'],
        url_path='copy-previous',
    )
    def copy_previous(self, request, pk=None):
        period = self.get_object()

        result = MonthlyPricingService.copy_previous_month(
            period_id=period.pk,
            actor=request.user,
        )

        return self._operation_response(result)

    @extend_schema(
        request=None,
        responses=PricingOperationResultSerializer,
    )
    @action(detail=True, methods=['post'])
    def lock(self, request, pk=None):
        period = self.get_object()

        result = MonthlyPricingService.lock_period(
            period_id=period.pk,
            actor=request.user,
        )

        return self._operation_response(result)

    @extend_schema(
        request=PricingPeriodUnlockSerializer,
        responses=PricingOperationResultSerializer,
    )
    @action(detail=True, methods=['post'])
    def unlock(self, request, pk=None):
        period = self.get_object()

        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        result = MonthlyPricingService.unlock_period(
            period_id=period.pk,
            actor=request.user,
            **serializer.validated_data,
        )

        return self._operation_response(result)

    @extend_schema(
        responses=PricingAuditLogSerializer(many=True),
    )
    @action(
        detail=True,
        methods=['get'],
        pagination_class=PageNumberPagination,
    )
    def audit(self, request, pk=None):
        period = self.get_object()

        queryset = pricing_period_audit(period.pk)

        paginator = self.paginator
        paginator.page_size = 20

        page = self.paginate_queryset(queryset)

        serializer = self.get_serializer(
            page,
            many=True,
        )

        return self.get_paginated_response(serializer.data)

    @extend_schema(
        responses={
            (200, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'): OpenApiTypes.BINARY,
        },
    )
    @action(
        detail=False,
        methods=['get'],
        url_path='template',
    )
    def template(self, request):
        path = settings.BASE_DIR / 'sample_data' / 'sample_monthly_menu.xlsx'

        if not path.is_file():
            raise NotFound('فایل نمونه اکسل موجود نیست.')

        response = FileResponse(
            path.open('rb'),
            as_attachment=True,
            filename='sample_monthly_menu.xlsx',
            content_type=('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'),
        )

        response['Cache-Control'] = 'no-store'
        return response

    @staticmethod
    def _validate_workbook_archive(path):
        try:
            with ZipFile(path) as archive:
                entries = archive.infolist()

                if len(entries) > 1024:
                    raise ValidationError(
                        {
                            'file': ['ساختار فایل اکسل بیش از حد بزرگ است.'],
                        }
                    )

                if sum(item.file_size for item in entries) > 50 * 1024 * 1024:
                    raise ValidationError(
                        {
                            'file': ['حجم محتوای استخراج‌شده اکسل بیش از حد مجاز است.'],
                        }
                    )

                if any(item.flag_bits & 1 for item in entries):
                    raise ValidationError(
                        {
                            'file': ['فایل اکسل رمزگذاری‌شده مجاز نیست.'],
                        }
                    )

                names = archive.namelist()

                if len(names) != len(set(names)):
                    raise ValidationError(
                        {
                            'file': ['ساختار داخلی فایل اکسل نامعتبر است.'],
                        }
                    )

                required = {
                    '[Content_Types].xml',
                    'xl/workbook.xml',
                }

                if not required.issubset(names):
                    raise ValidationError(
                        {
                            'file': ['فایل اکسل معتبر نیست.'],
                        }
                    )

        except BadZipFile as exc:
            raise ValidationError(
                {
                    'file': ['فایل اکسل معتبر نیست.'],
                }
            ) from exc

    @staticmethod
    def _preview_payload(request, checksum):
        return {
            'actor': str(request.user.pk),
            'sha256': checksum,
        }

    def _validate_preview_token(
        self,
        request,
        checksum,
        token,
    ):
        try:
            payload = signing.loads(
                token,
                salt=WORKBOOK_PREVIEW_SALT,
                max_age=WORKBOOK_PREVIEW_MAX_AGE,
            )
        except signing.BadSignature as exc:
            raise ValidationError(
                {
                    'preview_token': [
                        'پیش‌بررسی نامعتبر یا منقضی شده است.',
                    ],
                }
            ) from exc

        if payload != self._preview_payload(
            request,
            checksum,
        ):
            raise ValidationError(
                {
                    'preview_token': [
                        'پیش‌بررسی متعلق به این فایل یا کاربر نیست.',
                    ],
                }
            )

    def _process_workbook(self, request, *, dry_run):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        uploaded = serializer.validated_data['file']
        digest = sha256()
        size = 0

        with TemporaryDirectory(prefix='foodesk-monthly-import-') as folder:
            path = Path(folder) / 'monthly-menu.xlsx'

            with path.open('wb') as destination:
                for chunk in uploaded.chunks():
                    size += len(chunk)

                    if size > 5 * 1024 * 1024:
                        raise ValidationError(
                            {
                                'file': ['حجم فایل بیش از حد مجاز است.'],
                            }
                        )

                    digest.update(chunk)
                    destination.write(chunk)

            checksum = digest.hexdigest()

            if not dry_run:
                expected = serializer.validated_data['sha256']

                if checksum != expected:
                    raise ValidationError(
                        {
                            'file': [
                                'فایل تغییر کرده است. پیش‌بررسی را دوباره انجام دهید.',
                            ],
                        }
                    )

                self._validate_preview_token(
                    request,
                    checksum,
                    serializer.validated_data['preview_token'],
                )

            self._validate_workbook_archive(path)

            try:
                counts = import_monthly_menu(
                    path,
                    actor=request.user,
                    dry_run=dry_run,
                )

            except MenuWorkbookPriceConflict as exc:
                response = Response(
                    exc.payload,
                    status=status.HTTP_400_BAD_REQUEST,
                )
                response['Cache-Control'] = 'no-store'
                return response

            except MenuWorkbookValidationError as exc:
                raise ValidationError(
                    {
                        'file': exc.errors,
                    }
                ) from exc

        payload = {
            'sha256': checksum,
            'dry_run': dry_run,
            **counts,
        }

        if dry_run:
            payload['preview_token'] = signing.dumps(
                self._preview_payload(request, checksum),
                salt=WORKBOOK_PREVIEW_SALT,
            )

        result = MonthlyWorkbookResultSerializer(payload)

        response = Response(result.data)
        response['Cache-Control'] = 'no-store'

        return response

    @extend_schema(
        request=MonthlyWorkbookUploadSerializer,
        responses=MonthlyWorkbookResultSerializer,
    )
    @action(
        detail=False,
        methods=['post'],
        url_path='import-preview',
        parser_classes=[MultiPartParser],
    )
    def import_preview(self, request):
        return self._process_workbook(
            request,
            dry_run=True,
        )

    @extend_schema(
        request=MonthlyWorkbookImportSerializer,
        responses=MonthlyWorkbookResultSerializer,
    )
    @action(
        detail=False,
        methods=['post'],
        url_path='import',
        parser_classes=[MultiPartParser],
    )
    def import_workbook(self, request):
        return self._process_workbook(
            request,
            dry_run=False,
        )
