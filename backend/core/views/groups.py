from rest_framework import serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from django.contrib.auth.models import Group
from django.db import transaction
from django.shortcuts import get_object_or_404

from typing import ClassVar

from core.models import CustomUser
from core.permissions import HasChangedInitialPassword, IsSuperAdmin
from core.roles import ROLE_NAMES
from core.selectors.groups import group_members
from core.serializers import (
    GroupSerializer,
)


class GroupViewSet(viewsets.ModelViewSet):
    """Super-admin-only management of Django permission groups."""

    queryset = Group.objects.prefetch_related('permissions').order_by('name')
    serializer_class = GroupSerializer

    permission_classes: ClassVar[list] = [
        IsAuthenticated,
        HasChangedInitialPassword,
        IsSuperAdmin,
    ]

    http_method_names: ClassVar[list] = [
        'get',
        'post',
        'patch',
        'delete',
        'head',
        'options',
    ]

    def partial_update(self, request, *args, **kwargs):
        group = self.get_object()

        if group.name in ROLE_NAMES:
            raise PermissionDenied('System groups cannot be modified through this API.')

        return super().partial_update(request, *args, **kwargs)

    def destroy(self, request, *args, **kwargs):
        group = self.get_object()

        if group.name in ROLE_NAMES:
            raise PermissionDenied('System groups cannot be deleted.')

        return super().destroy(request, *args, **kwargs)

    @action(
        detail=True,
        methods=['get', 'post'],
        url_path='members',
        url_name='members',
    )
    @transaction.atomic
    def members(self, request, pk=None):
        group = self.get_object()

        if request.method == 'GET':
            users = group_members(group)
            return Response(list(users))

        if group.name in ROLE_NAMES:
            raise PermissionDenied('System group membership cannot be changed through this API.')

        field = serializers.IntegerField(min_value=1)
        user_id = field.run_validation(request.data.get('user_id'))

        user = get_object_or_404(
            CustomUser.objects.select_for_update(),
            pk=user_id,
        )

        group = get_object_or_404(
            Group.objects.select_for_update(),
            pk=group.pk,
        )

        if group.name in ROLE_NAMES:
            raise PermissionDenied('System group membership cannot be changed through this API.')

        group.user_set.add(user)

        return Response(
            {
                'group_id': group.pk,
                'user_id': user.pk,
                'added': True,
            }
        )

    @action(
        detail=True,
        methods=['delete'],
        url_path=r'members/(?P<user_id>[0-9]+)',
        url_name='member-detail',
    )
    @transaction.atomic
    def remove_member(self, request, pk=None, user_id=None):
        group = self.get_object()

        if group.name in ROLE_NAMES:
            raise PermissionDenied('System group membership cannot be changed through this API.')

        user = get_object_or_404(
            CustomUser.objects.select_for_update(),
            pk=user_id,
        )

        group = get_object_or_404(
            Group.objects.select_for_update(),
            pk=group.pk,
        )

        if group.name in ROLE_NAMES:
            raise PermissionDenied('System group membership cannot be changed through this API.')

        group.user_set.remove(user)

        return Response(status=status.HTTP_204_NO_CONTENT)
