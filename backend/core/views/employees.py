from drf_spectacular.openapi import AutoSchema
from drf_spectacular.utils import extend_schema
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from django.contrib.admin.models import CHANGE, LogEntry
from django.contrib.contenttypes.models import ContentType
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import transaction
from django.views.decorators.debug import sensitive_variables

from typing import ClassVar

from core.models import CustomUser
from core.paginations import EmployeeSearchPagination
from core.permissions import HasChangedInitialPassword, IsHRFoodOrSuperAdmin
from core.serializers import (
    EmployeeCreateSerializer,
    EmployeeSerializer,
    EmployeeUpdateSerializer,
)
from core.serializers.common import convert_validation_error
from core.serializers.employees import (
    EmployeePasswordResetSerializer,
    EmployeeSearchQuerySerializer,
    EmployeeSearchSerializer,
    EmployeeViewerRoleResponseSerializer,
    EmployeeViewerRoleUpdateSerializer,
)
from core.services import reset_employee_password
from core.services.employees import update_employee_viewer_role


class ViewerRoleAutoSchema(AutoSchema):
    def _get_request_body(self, *args, **kwargs):
        body = super()._get_request_body(*args, **kwargs)

        if body is not None:
            body['required'] = True

        return body


class EmployeeViewSet(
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
        IsHRFoodOrSuperAdmin,
    ]
    queryset = CustomUser.objects.having_profile().with_employee_details()

    def get_serializer_class(self):
        if self.action == 'viewer_role':
            return EmployeeViewerRoleUpdateSerializer
        if self.action == 'reset_password':
            return EmployeePasswordResetSerializer
        if self.action == 'search':
            return EmployeeSearchSerializer
        if self.action == 'create':
            return EmployeeCreateSerializer
        if self.action == 'partial_update':
            return EmployeeUpdateSerializer
        return EmployeeSerializer

    @transaction.atomic
    def perform_update(self, serializer):
        employee = CustomUser.objects.select_for_update().get(
            pk=serializer.instance.pk,
        )

        # Recheck the target after acquiring the database row lock.
        self.check_object_permissions(self.request, employee)

        serializer.instance = employee

        profile = employee.profile

        before = {
            'first_name': employee.first_name,
            'last_name': employee.last_name,
            'personnel_number': employee.username,
            'building_number': profile.building_id,
            'department_number': profile.department_id,
            'is_active': employee.is_active,
        }

        updated = serializer.save()
        profile = updated.profile

        after = {
            'first_name': updated.first_name,
            'last_name': updated.last_name,
            'personnel_number': updated.username,
            'building_number': profile.building_id,
            'department_number': profile.department_id,
            'is_active': updated.is_active,
        }

        changed_fields = [field for field in before if before[field] != after[field]]

        if changed_fields:
            LogEntry.objects.create(
                user=self.request.user,
                content_type=ContentType.objects.get_for_model(CustomUser),
                object_id=str(updated.pk),
                object_repr=str(updated)[:200],
                action_flag=CHANGE,
                change_message='Employee management: ' + ', '.join(changed_fields),
            )

    @action(
        detail=False,
        methods=['get'],
        pagination_class=EmployeeSearchPagination,
        serializer_class=EmployeeSearchSerializer,
    )
    def search(self, request):
        params = EmployeeSearchQuerySerializer(
            data=request.query_params,
        )
        params.is_valid(raise_exception=True)

        queryset = self.get_queryset().search_employees(params.validated_data['q']).with_roles()

        page = self.paginate_queryset(queryset)
        serializer = self.get_serializer(page, many=True)

        return self.get_paginated_response(serializer.data)

    @extend_schema(
        request=EmployeePasswordResetSerializer,
        responses={204: None},
    )
    @action(
        detail=True,
        methods=['post'],
        url_path='reset-password',
        serializer_class=EmployeePasswordResetSerializer,
    )
    @transaction.atomic
    @sensitive_variables()
    def reset_password(self, request, pk=None):
        target = self.get_object()

        employee = CustomUser.objects.select_for_update().get(
            pk=target.pk,
        )

        self.check_object_permissions(request, employee)

        if employee.pk == request.user.pk:
            raise PermissionDenied(
                'Use the personal password change endpoint.',
            )

        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        try:
            updated = reset_employee_password(
                employee,
                new_password=serializer.validated_data['new_password'],
            )
        except DjangoValidationError as exc:
            raise convert_validation_error(exc) from exc

        LogEntry.objects.create(
            user=request.user,
            content_type=ContentType.objects.get_for_model(CustomUser),
            object_id=str(updated.pk),
            object_repr=str(updated)[:200],
            action_flag=CHANGE,
            change_message='Employee password reset by administrator.',
        )

        return Response(status=status.HTTP_204_NO_CONTENT)

    @extend_schema(
        request={
            'application/json': {
                'type': 'object',
                'required': ['enabled'],
                'additionalProperties': False,
                'properties': {
                    'enabled': {
                        'type': 'boolean',
                        'description': 'Grant or remove the Viewer role.',
                    },
                },
            },
        },
        responses={200: EmployeeViewerRoleResponseSerializer},
    )
    @action(
        detail=True,
        methods=['patch'],
        url_path='viewer-role',
        serializer_class=EmployeeViewerRoleUpdateSerializer,
        schema=ViewerRoleAutoSchema(),
    )
    @transaction.atomic
    def viewer_role(self, request, pk=None):
        target = self.get_object()

        employee = CustomUser.objects.select_for_update().get(
            pk=target.pk,
        )

        self.check_object_permissions(request, employee)

        if employee.pk == request.user.pk:
            raise PermissionDenied(
                'You cannot modify your own roles.',
            )

        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        enabled = serializer.validated_data['enabled']

        try:
            employee, changed = update_employee_viewer_role(
                employee,
                enabled=enabled,
            )
        except DjangoValidationError as exc:
            raise convert_validation_error(exc) from exc

        if changed:
            message = (
                'Employee management: Viewer role granted.' if enabled else 'Employee management: Viewer role removed.'
            )

            LogEntry.objects.create(
                user=request.user,
                content_type=ContentType.objects.get_for_model(CustomUser),
                object_id=str(employee.pk),
                object_repr=str(employee)[:200],
                action_flag=CHANGE,
                change_message=message,
            )

        result = {
            'id': employee.pk,
            'roles': sorted(
                employee.groups.values_list('name', flat=True),
            ),
        }

        return Response(
            EmployeeViewerRoleResponseSerializer(result).data,
        )
