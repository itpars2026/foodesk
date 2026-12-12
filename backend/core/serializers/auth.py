from rest_framework import serializers

from django.contrib.auth import authenticate
from django.core.exceptions import ValidationError as DjangoValidationError

from core.models import CustomUser
from core.serializers.common import convert_validation_error
from core.validators import validate_new_password


class SessionUserSerializer(serializers.ModelSerializer):
    roles = serializers.SerializerMethodField()
    permissions = serializers.SerializerMethodField()

    class Meta:
        model = CustomUser
        fields = (
            'id',
            'username',
            'first_name',
            'last_name',
            'is_active',
            'is_superuser',
            'must_change_password',
            'roles',
            'permissions',
        )
        read_only_fields = fields

    def get_roles(self, user: CustomUser) -> list[str]:
        return list(user.groups.order_by('name').values_list('name', flat=True))

    def get_permissions(self, user: CustomUser) -> list[str]:
        if not user.is_active:
            return []
        return sorted(user.get_all_permissions())


class LoginSerializer(serializers.Serializer):
    username = serializers.CharField(max_length=150)
    password = serializers.CharField(trim_whitespace=False, write_only=True)

    def validate(self, attrs):
        user = authenticate(
            request=self.context.get('request'),
            username=attrs['username'],
            password=attrs['password'],
        )
        if user is None:
            raise serializers.ValidationError({'non_field_errors': ['نام کاربری یا رمز عبور اشتباه است.']})
        attrs['user'] = user
        return attrs


class ChangePasswordSerializer(serializers.Serializer):
    old_password = serializers.CharField(trim_whitespace=False, write_only=True)
    new_password = serializers.CharField(trim_whitespace=False, write_only=True)
    new_password_confirm = serializers.CharField(
        trim_whitespace=False,
        write_only=True,
    )

    def validate(self, attrs):
        user = self.context.get('locked_user')
        if user is None:
            user = self.context['request'].user
        if not user.check_password(attrs['old_password']):
            raise serializers.ValidationError({'old_password': 'The current password is incorrect.'})
        if attrs['new_password'] != attrs['new_password_confirm']:
            raise serializers.ValidationError({'new_password_confirm': 'The two password values do not match.'})
        try:
            validate_new_password(attrs['new_password'], user)
        except DjangoValidationError as exc:
            raise convert_validation_error(exc) from exc
        return attrs
