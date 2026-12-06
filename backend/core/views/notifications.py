from rest_framework import mixins, viewsets
from rest_framework.decorators import action
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from django.utils import timezone

from core.models import NotificationRecipient
from core.paginations import NotificationPagination
from core.permissions import HasChangedInitialPassword
from core.selectors.notifications import visible_notifications
from core.serializers import (
    NotificationSerializer,
)


class NotificationViewSet(mixins.ListModelMixin, viewsets.GenericViewSet):
    queryset = NotificationRecipient.objects.none()
    serializer_class = NotificationSerializer
    pagination_class = NotificationPagination

    lookup_field = 'notification_id'
    lookup_url_kwarg = 'pk'

    permission_classes = (
        IsAuthenticated,
        HasChangedInitialPassword,
    )
    http_method_names = ('get', 'post', 'head', 'options')

    @action(detail=False, methods=['post'], url_path='manage')
    def manage_create(self, request):
        from core.notifications.management import create_manual_notification

        result = create_manual_notification(request.user, request.data)
        return Response(result, status=201)

    @action(detail=False, methods=['get'], url_path='manage/roles')
    def manage_roles(self, request):
        from core.notifications.management import list_target_roles

        return Response(list_target_roles(request.user))

    def get_queryset(self):
        now = timezone.now()

        return visible_notifications(self.request.user, now=now)

    @action(detail=False, methods=['get'], url_path='unread-count')
    def unread_count(self, request):
        count = (
            self.get_queryset()
            .filter(
                read_at__isnull=True,
            )
            .count()
        )

        return Response({'unread_count': count})

    @action(detail=True, methods=['post'], url_path='read', url_name='read')
    def mark_read(self, request, pk=None):
        recipient = self.get_object()

        if recipient.read_at is None:
            recipient.read_at = timezone.now()
            recipient.save(
                update_fields=[
                    'read_at',
                    'datetime_modified',
                ],
            )

        serializer = self.get_serializer(recipient)
        return Response(serializer.data)

    @action(detail=False, methods=['post'], url_path='read-all')
    def read_all(self, request):
        now = timezone.now()

        count = (
            self.get_queryset()
            .filter(
                read_at__isnull=True,
            )
            .update(
                read_at=now,
                datetime_modified=now,
            )
        )

        return Response(
            {
                'marked_read': count,
                'unread_count': 0,
            }
        )
