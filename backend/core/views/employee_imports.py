from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiResponse, extend_schema
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied
from rest_framework.pagination import PageNumberPagination
from rest_framework.parsers import MultiPartParser
from rest_framework.permissions import BasePermission, IsAuthenticated
from rest_framework.response import Response

from django.core.exceptions import ValidationError
from django.views.decorators.debug import sensitive_variables

from typing import ClassVar

from openpyxl import Workbook

from common.excel.workbook import workbook_response
from core.excel.imports.employees import EMPLOYEE_HEADERS, EMPLOYEE_SHEET
from core.models import EmployeeImportJob
from core.permissions import HasChangedInitialPassword
from core.serializers.employee_imports import EmployeeImportJobSerializer, EmployeeImportUploadSerializer
from core.services.employee_import import _require_import_actor
from core.services.employee_import_jobs import (
    ActiveEmployeeImport,
    EmployeeImportStorageUnavailable,
    submit_employee_import,
)


class CanImportEmployees(BasePermission):
    message = 'You do not have permission to import employees.'

    def has_permission(self, request, view):
        if not request.user or not request.user.is_authenticated:
            return False
        try:
            _require_import_actor(request.user)
        except ValidationError:
            return False
        return True


class EmployeeImportPagination(PageNumberPagination):
    page_size = 20


class EmployeeImportViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, viewsets.GenericViewSet):
    permission_classes: ClassVar[list] = [IsAuthenticated, HasChangedInitialPassword, CanImportEmployees]
    parser_classes: ClassVar[list] = [MultiPartParser]
    http_method_names: ClassVar[list] = ['get', 'post', 'head', 'options']
    pagination_class = EmployeeImportPagination
    serializer_class = EmployeeImportJobSerializer
    queryset = EmployeeImportJob.objects.none()
    lookup_value_regex = r'[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}'

    def get_queryset(self):
        user = self.request.user
        if not user or not user.is_authenticated:
            return EmployeeImportJob.objects.none()
        return EmployeeImportJob.objects.filter(created_by_id=user.pk).order_by('-created_at', '-pk')

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response['Cache-Control'] = 'no-store'
        return response

    @extend_schema(
        request={
            'multipart/form-data': {
                'type': 'object',
                'required': ['file'],
                'properties': {'file': {'type': 'string', 'format': 'binary'}},
            },
        },
        responses={
            202: EmployeeImportJobSerializer,
            409: OpenApiResponse(description='An active import already exists.'),
            503: OpenApiResponse(description='Private storage or task queue is unavailable.'),
        },
    )
    @sensitive_variables()
    def create(self, request):
        serializer = EmployeeImportUploadSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            job, queue_failed = submit_employee_import(
                actor_id=request.user.pk,
                uploaded_file=serializer.validated_data['file'],
            )
        except ActiveEmployeeImport:
            return Response({'detail': 'An active import already exists.'}, status=status.HTTP_409_CONFLICT)
        except EmployeeImportStorageUnavailable:
            return Response({'detail': 'Private storage is unavailable.'}, status=status.HTTP_503_SERVICE_UNAVAILABLE)
        except ValidationError as exc:
            raise PermissionDenied('Employee import is not authorized.') from exc
        if queue_failed:
            return Response(
                {'detail': 'Could not queue employee import. Submit a new workbook.'},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )
        return Response(EmployeeImportJobSerializer(job).data, status=status.HTTP_202_ACCEPTED)

    @extend_schema(
        responses={
            (200, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'): OpenApiTypes.BINARY,
        }
    )
    @action(detail=False, methods=['get'])
    def template(self, request):
        workbook = Workbook()
        sheet = workbook.active
        sheet.title = EMPLOYEE_SHEET
        sheet.append([*EMPLOYEE_HEADERS, 'first_name', 'last_name'])
        for column in ('A', 'B', 'C', 'D'):
            sheet.column_dimensions[column].number_format = '@'
            sheet.column_dimensions[column].width = 22
        sheet.freeze_panes = 'A2'
        return workbook_response(workbook, 'employees-template.xlsx', close=True)
