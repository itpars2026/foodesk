from drf_spectacular.utils import extend_schema, inline_serializer
from rest_framework import serializers, viewsets
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from typing import ClassVar


class HealthViewSet(viewsets.ViewSet):
    authentication_classes: ClassVar[list] = []
    permission_classes: ClassVar[list] = [AllowAny]

    @extend_schema(
        responses=inline_serializer(
            name='HealthResponse',
            fields={'status': serializers.CharField()},
        )
    )
    def list(self, request):
        return Response({'status': 'ok'})
