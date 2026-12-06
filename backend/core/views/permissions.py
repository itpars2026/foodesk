from drf_spectacular.utils import extend_schema, inline_serializer
from rest_framework import serializers, viewsets
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from typing import ClassVar

from core.permissions import HasChangedInitialPassword, IsSuperAdmin
from core.selectors.permissions import assignable_permissions


class PermissionViewSet(viewsets.ViewSet):
    """List permissions that may be assigned to custom groups."""

    permission_classes: ClassVar[list] = [
        IsAuthenticated,
        HasChangedInitialPassword,
        IsSuperAdmin,
    ]

    http_method_names: ClassVar[list] = ['get', 'head', 'options']

    @extend_schema(
        responses=inline_serializer(
            name='AssignablePermission',
            fields={
                'id': serializers.IntegerField(),
                'app_label': serializers.CharField(),
                'codename': serializers.CharField(),
                'name': serializers.CharField(),
            },
            many=True,
        ),
    )
    def list(self, request):
        permissions = assignable_permissions()

        return Response(
            [
                {
                    'id': permission.pk,
                    'app_label': permission.content_type.app_label,
                    'codename': permission.codename,
                    'name': permission.name,
                }
                for permission in permissions
            ]
        )
