from drf_spectacular.openapi import AutoSchema
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from django.contrib.admin.models import CHANGE, LogEntry
from django.contrib.auth.models import Group
from django.contrib.contenttypes.models import ContentType
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import IntegrityError, transaction
from django.db.models import Exists, OuterRef
from django.views.decorators.debug import sensitive_variables

from typing import ClassVar

from core.models import CustomUser
from core.paginations import EmployeeSearchPagination
from core.permissions import HasChangedInitialPassword, IsHRFoodOrSuperAdmin, IsSuperAdmin
from core.roles import EMPLOYEE_ROLE, HR_FOOD_ROLE
from core.serializers import (
    EmployeeCreateSerializer,
    EmployeeSerializer,
    EmployeeUpdateSerializer,
)
from core.serializers.common import convert_validation_error
from core.serializers.employees import (
    BuildingCreateSerializer,
    DepartmentCreateSerializer,
    EmployeeGroupsResponseSerializer,
    EmployeeGroupsUpdateSerializer,
    EmployeePasswordResetSerializer,
    EmployeeSearchPageSerializer,
    EmployeeSearchQuerySerializer,
    EmployeeSearchSerializer,
    EmployeeViewerRoleResponseSerializer,
    EmployeeViewerRoleUpdateSerializer,
)
from core.services import reset_employee_password
from core.services.employees import update_employee_groups, update_employee_viewer_role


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
        if self.action in ('buildings', 'departments', 'groups'):
            return super().get_serializer_class()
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

        if employee.pk == self.request.user.pk and serializer.validated_data.get('is_active') is False:
            raise PermissionDenied('You cannot deactivate your own account.')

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

    @extend_schema(
        parameters=[
            EmployeeSearchQuerySerializer,
            OpenApiParameter(
                name='cursor',
                type=OpenApiTypes.STR,
                required=False,
                description='Opaque pagination cursor.',
            ),
            OpenApiParameter(
                name='limit',
                type={
                    'type': 'integer',
                    'minimum': 1,
                    'maximum': 100,
                    'default': 20,
                },
                required=False,
                description='Number of employees per page.',
            ),
        ],
        responses={200: EmployeeSearchPageSerializer},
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

        queryset = (
            self.get_queryset()
            .search_employees(params.validated_data['q'])
            .with_roles()
            .annotate(
                has_direct_employee_permissions=Exists(
                    CustomUser.objects.filter(pk=OuterRef('pk'), user_permissions__isnull=False),
                ),
            )
        )

        user = request.user
        is_hr_food = not user.is_superuser and user.groups.filter(name=HR_FOOD_ROLE).exists()
        actions = {
            action: IsHRFoodOrSuperAdmin.can_manage_employee_action(user, action, is_hr_food=is_hr_food)
            for action in ('partial_update', 'reset_password', 'viewer_role')
        }

        page = self.paginate_queryset(queryset)
        serializer = self.get_serializer(
            page,
            many=True,
            context={**self.get_serializer_context(), 'employee_actions': actions},
        )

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

    def _create_organization_reference(self, request):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            with transaction.atomic():
                serializer.save()
        except IntegrityError as exc:
            if getattr(exc.__cause__, 'sqlstate', None) != '23505':
                raise
            raise ValidationError({'number': 'This number already exists.'}) from exc
        return Response(serializer.data, status=status.HTTP_201_CREATED)

    @extend_schema(request=BuildingCreateSerializer, responses={201: BuildingCreateSerializer})
    @action(detail=False, methods=['post'], serializer_class=BuildingCreateSerializer)
    def buildings(self, request):
        return self._create_organization_reference(request)

    @extend_schema(request=DepartmentCreateSerializer, responses={201: DepartmentCreateSerializer})
    @action(detail=False, methods=['post'], serializer_class=DepartmentCreateSerializer)
    def departments(self, request):
        return self._create_organization_reference(request)

    @extend_schema(methods=['GET'], responses={200: EmployeeGroupsResponseSerializer})
    @extend_schema(
        methods=['PATCH'], request=EmployeeGroupsUpdateSerializer, responses={200: EmployeeGroupsResponseSerializer}
    )
    @action(
        detail=True,
        methods=['get', 'patch'],
        serializer_class=EmployeeGroupsUpdateSerializer,
        permission_classes=[IsAuthenticated, HasChangedInitialPassword, IsSuperAdmin],
    )
    @transaction.atomic
    def groups(self, request, pk=None):
        employee = self.get_object()
        if not IsHRFoodOrSuperAdmin.can_manage_employee_groups(request.user, employee):
            raise PermissionDenied('Protected account or insufficient permissions.')

        if request.method == 'PATCH':
            serializer = self.get_serializer(data=request.data)
            serializer.is_valid(raise_exception=True)
            try:
                employee, added, removed = update_employee_groups(
                    employee,
                    actor=request.user,
                    **serializer.validated_data,
                )
            except DjangoValidationError as exc:
                raise convert_validation_error(exc) from exc
            if added or removed:
                LogEntry.objects.create(
                    user=request.user,
                    content_type=ContentType.objects.get_for_model(CustomUser),
                    object_id=str(employee.pk),
                    object_repr=str(employee)[:200],
                    action_flag=CHANGE,
                    change_message=f'Employee groups: added IDs {added}; removed IDs {removed}.',
                )

        selected = set(employee.groups.values_list('pk', flat=True))
        result = {
            'id': employee.pk,
            'groups': [
                {
                    'id': group.pk,
                    'name': group.name,
                    'selected': group.pk in selected,
                    'removable': group.name != EMPLOYEE_ROLE,
                }
                for group in Group.objects.order_by('name', 'pk')
            ],
        }
        return Response(EmployeeGroupsResponseSerializer(result).data)
