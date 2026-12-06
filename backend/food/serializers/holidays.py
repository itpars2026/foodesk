from rest_framework import serializers


class HolidayInputSerializer(serializers.Serializer):
    date = serializers.DateField()
    description = serializers.CharField(max_length=255, allow_blank=False)

    def validate_date(self, value):
        from django.utils import timezone

        if value > timezone.localdate():
            raise serializers.ValidationError('ثبت تعطیلی برای تاریخ آینده مجاز نیست.')

        return value


def serialize_holiday(holiday):
    def serialize_user(user):
        if user is None:
            return None

        return {
            'id': user.pk,
            'username': user.username,
            'full_name': user.get_full_name() or user.username,
        }

    return {
        'id': holiday.pk,
        'date': holiday.date.isoformat(),
        'description': holiday.description,
        'is_active': holiday.is_active,
        'created_by': serialize_user(holiday.created_by),
        'cancelled_by': serialize_user(holiday.cancelled_by),
        'cancelled_at': holiday.cancelled_at.isoformat() if holiday.cancelled_at is not None else None,
    }


class HolidayUserSerializer(serializers.Serializer):
    id = serializers.IntegerField()
    username = serializers.CharField()
    full_name = serializers.CharField()


class HolidayOutputSerializer(serializers.Serializer):
    id = serializers.IntegerField()
    date = serializers.DateField()
    description = serializers.CharField()
    is_active = serializers.BooleanField()
    created_by = HolidayUserSerializer(allow_null=True)
    cancelled_by = HolidayUserSerializer(allow_null=True)
    cancelled_at = serializers.DateTimeField(allow_null=True)


class HolidayPreviewSerializer(serializers.Serializer):
    date = serializers.DateField()
    is_holiday = serializers.BooleanField()
    reservation_count = serializers.IntegerField()
    affected_users = serializers.IntegerField()
    total_toman = serializers.IntegerField()


class HolidayCancelPreviewSerializer(serializers.Serializer):
    id = serializers.IntegerField()
    date = serializers.DateField()
    reservation_count = serializers.IntegerField()
    affected_users = serializers.IntegerField()
    total_toman = serializers.IntegerField()


class HolidayCancelOutputSerializer(serializers.Serializer):
    id = serializers.IntegerField()
    is_active = serializers.BooleanField()
    restored_count = serializers.IntegerField()
