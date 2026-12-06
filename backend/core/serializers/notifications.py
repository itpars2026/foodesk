from rest_framework import serializers
from rest_framework.exceptions import ValidationError

from core.models import Notification, NotificationRecipient
from core.roles import EMPLOYEE_ROLE, HR_FOOD_ROLE, VIEWER_ROLE


class NotificationSerializer(serializers.ModelSerializer):
    id = serializers.IntegerField(source='notification_id', read_only=True)
    title = serializers.CharField(source='notification.title', read_only=True)

    message = serializers.CharField(source='notification.message', read_only=True)
    notification_type = serializers.CharField(source='notification.notification_type', read_only=True)

    starts_at = serializers.DateTimeField(source='notification.starts_at', read_only=True)
    is_read = serializers.SerializerMethodField()

    class Meta:
        model = NotificationRecipient
        fields = (
            'id',
            'title',
            'message',
            'notification_type',
            'starts_at',
            'read_at',
            'is_read',
        )
        read_only_fields = fields

    def get_is_read(self, obj: NotificationRecipient) -> bool:
        return obj.read_at is not None


ALLOWED_TARGET_ROLES = (
    EMPLOYEE_ROLE,
    HR_FOOD_ROLE,
    VIEWER_ROLE,
)


class ManualNotificationSerializer(serializers.Serializer):
    title = serializers.CharField(max_length=200, trim_whitespace=True)
    message = serializers.CharField(trim_whitespace=True)
    notification_type = serializers.ChoiceField(
        choices=Notification.NotificationType.choices,
        default=Notification.NotificationType.INFO,
    )
    send_to_all = serializers.BooleanField(required=True)
    role_names = serializers.ListField(
        child=serializers.CharField(),
        required=False,
        allow_empty=False,
    )

    def validate(self, attrs):
        send_to_all = attrs['send_to_all']
        role_names = attrs.get('role_names', [])

        if send_to_all and role_names:
            raise ValidationError({'role_names': 'Do not specify roles when sending to all users.'})

        if not send_to_all and not role_names:
            raise ValidationError({'role_names': 'Select at least one recipient role.'})

        if len(role_names) != len(set(role_names)):
            raise ValidationError({'role_names': 'Duplicate roles are not allowed.'})

        unknown_roles = set(role_names) - set(ALLOWED_TARGET_ROLES)
        if unknown_roles:
            raise ValidationError({'role_names': 'One or more recipient roles are invalid.'})

        return attrs
