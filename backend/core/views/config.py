from drf_spectacular.utils import extend_schema, inline_serializer
from rest_framework import serializers, viewsets
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from django.conf import settings

from typing import ClassVar

from core.models import SiteSettings


class ConfigViewSet(viewsets.ViewSet):
    """Public, read-only application branding configuration."""

    authentication_classes: ClassVar[list] = []
    permission_classes: ClassVar[list] = [AllowAny]
    http_method_names: ClassVar[list] = ['get', 'head', 'options']

    @extend_schema(
        responses=inline_serializer(
            name='PublicSiteConfig',
            fields={
                'site_name': serializers.CharField(),
                'site_name_en': serializers.CharField(),
                'site_description': serializers.CharField(),
                'logo_url': serializers.URLField(allow_null=True),
                'favicon_url': serializers.URLField(allow_null=True),
                'features': serializers.DictField(child=serializers.BooleanField()),
            },
        )
    )
    def list(self, request):
        config = SiteSettings.objects.filter(pk=1).first()

        if config is None:
            return Response(
                {
                    'site_name': 'فود',
                    'site_name_en': 'Foodesk',
                    'site_description': 'سامانه رزرو غذای سازمانی',
                    'logo_url': None,
                    'favicon_url': None,
                    'features': {'monthly_subsidy_enabled': settings.MONTHLY_SUBSIDY_ENABLED},
                }
            )

        return Response(
            {
                'site_name': config.site_name,
                'site_name_en': config.site_name_en,
                'site_description': config.site_description,
                'logo_url': config.logo.url if config.logo else None,
                'favicon_url': config.favicon.url if config.favicon else None,
                'features': {'monthly_subsidy_enabled': settings.MONTHLY_SUBSIDY_ENABLED},
            }
        )
