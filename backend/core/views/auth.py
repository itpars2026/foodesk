from drf_spectacular.utils import extend_schema, inline_serializer
from rest_framework import serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response

from django.conf import settings
from django.contrib.auth import login as auth_login, logout as auth_logout, update_session_auth_hash
from django.db import transaction
from django.http import Http404
from django.middleware.csrf import get_token
from django.shortcuts import get_object_or_404
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import csrf_protect, ensure_csrf_cookie
from django.views.decorators.debug import sensitive_variables

from typing import ClassVar

from core.models import CustomUser, Profile
from core.permissions import HasChangedInitialPassword
from core.selectors.profiles import profile_options
from core.serializers import (
    ChangePasswordSerializer,
    LoginSerializer,
    MonthlySubsidyUpdateSerializer,
    ProfileSerializer,
    SessionUserSerializer,
)
from core.services.subsidies import (
    can_change_subsidy,
    current_and_next_jalali_month,
    effective_subsidy,
    subsidy_deadline,
)


class AuthViewSet(viewsets.GenericViewSet):
    permission_classes: ClassVar[list] = [IsAuthenticated]
    serializer_class = SessionUserSerializer

    def get_serializer_class(self):
        serializer_classes = {
            'login': LoginSerializer,
            'session': SessionUserSerializer,
            'profile': ProfileSerializer,
            'change_password': ChangePasswordSerializer,
        }
        return serializer_classes.get(self.action, self.serializer_class)

    @extend_schema(
        responses=inline_serializer(
            name='CsrfTokenResponse',
            fields={'csrf_token': serializers.CharField()},
        )
    )
    @action(
        detail=False,
        methods=['get'],
        authentication_classes=[],
        permission_classes=[AllowAny],
    )
    @method_decorator(ensure_csrf_cookie)
    def csrf(self, request):
        return Response({'csrf_token': get_token(request)})

    @extend_schema(responses={200: SessionUserSerializer})
    @action(
        detail=False,
        methods=['post'],
        authentication_classes=[],
        permission_classes=[AllowAny],
    )
    @method_decorator(csrf_protect)
    def login(self, request):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = serializer.validated_data['user']
        auth_login(request, user)
        return Response(SessionUserSerializer(user).data)

    @action(detail=False, methods=['get'], permission_classes=[AllowAny])
    def session(self, request):
        if not request.user.is_authenticated:
            return Response({'authenticated': False})

        return Response(self.get_serializer(request.user).data)

    @extend_schema(responses={200: SessionUserSerializer})
    @action(detail=False, methods=['post'], url_path='change-password')
    @transaction.atomic
    @sensitive_variables()
    def change_password(self, request):
        authenticated_user = request.user

        user = CustomUser.objects.select_for_update().get(
            pk=authenticated_user.pk,
        )

        if (
            not user.is_active
            or user.auth_version != authenticated_user.auth_version
            or user.password != authenticated_user.password
        ):
            raise PermissionDenied(
                'Your authentication state has changed. Sign in again.',
            )

        serializer = self.get_serializer(
            data=request.data,
            context={
                **self.get_serializer_context(),
                'locked_user': user,
            },
        )

        serializer.is_valid(raise_exception=True)

        user.set_password(serializer.validated_data['new_password'])
        user.must_change_password = False

        user.save(
            update_fields=('password', 'must_change_password'),
        )

        transaction.on_commit(
            lambda: update_session_auth_hash(request, user),
        )

        return Response(SessionUserSerializer(user).data)

    @action(detail=False, methods=['get', 'patch'])
    def profile(self, request):
        profile = request.user.profile

        if request.method == 'GET':
            return Response(self.get_serializer(profile).data)

        serializer = self.get_serializer(
            profile,
            data=request.data,
            partial=True,
        )
        serializer.is_valid(raise_exception=True)
        serializer.save()

        return Response(serializer.data)

    @extend_schema(
        request=inline_serializer(
            name='MonthlySubsidyUpdateRequest',
            fields={
                'jalali_year': serializers.IntegerField(min_value=1),
                'jalali_month': serializers.IntegerField(min_value=1, max_value=12),
                'receive_subsidy': serializers.BooleanField(),
            },
        ),
        responses={
            200: inline_serializer(
                name='MonthlySubsidyMonthResponse',
                fields={
                    'jalali_year': serializers.IntegerField(),
                    'jalali_month': serializers.IntegerField(),
                    'receive_subsidy': serializers.BooleanField(),
                    'can_change': serializers.BooleanField(),
                    'deadline': serializers.DateTimeField(),
                },
            )
        },
    )
    @action(
        detail=False,
        methods=['get', 'patch'],
        url_path='subsidy-preferences',
        permission_classes=[
            IsAuthenticated,
            HasChangedInitialPassword,
        ],
    )
    def subsidy_preferences(self, request):
        if not settings.MONTHLY_SUBSIDY_ENABLED:
            raise Http404

        profile = get_object_or_404(Profile, user=request.user)

        if request.method == 'GET':
            months = current_and_next_jalali_month()
            return Response(
                {
                    'months': [self._subsidy_result(profile, year, month) for year, month in months],
                }
            )

        serializer = MonthlySubsidyUpdateSerializer(
            data=request.data,
            context={'profile': profile},
        )
        serializer.is_valid(raise_exception=True)
        preference = serializer.save()

        return Response(
            self._subsidy_result(
                profile,
                preference.jalali_year,
                preference.jalali_month,
            )
        )

    @staticmethod
    def _subsidy_result(profile, year, month):
        return {
            'jalali_year': year,
            'jalali_month': month,
            'receive_subsidy': effective_subsidy(profile, year, month),
            'can_change': can_change_subsidy(year, month),
            'deadline': subsidy_deadline(year, month),
        }

    @action(detail=False, methods=['get'], url_path='profile-options')
    def profile_options(self, request):
        buildings, departments = profile_options()

        return Response(
            {
                'buildings': buildings,
                'departments': departments,
            }
        )

    @extend_schema(request=None, responses={204: None})
    @action(detail=False, methods=['post'])
    def logout(self, request):
        auth_logout(request)
        return Response(status=status.HTTP_204_NO_CONTENT)
