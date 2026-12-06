from rest_framework import serializers

from django.core.exceptions import ValidationError as DjangoValidationError

from core.models import Building, Department, Profile
from core.serializers.common import convert_validation_error
from core.services import update_profile_preferences


class ProfileSerializer(serializers.ModelSerializer):
    building_number = serializers.CharField(source='building.number', read_only=True, allow_null=True)
    department_number = serializers.CharField(source='department.number', read_only=True, allow_null=True)

    building = serializers.PrimaryKeyRelatedField(
        queryset=Building.objects.filter(is_active=True),
        required=False,
    )
    department = serializers.PrimaryKeyRelatedField(
        queryset=Department.objects.filter(is_active=True),
        required=False,
    )

    class Meta:
        model = Profile
        fields = (
            'personnel_number',
            'building',
            'building_number',
            'department',
            'department_number',
        )
        read_only_fields = (
            'personnel_number',
            'building_number',
            'department_number',
        )

    def update(self, instance, validated_data):
        try:
            return update_profile_preferences(
                instance.user,
                **validated_data,
            )
        except DjangoValidationError as exc:
            raise convert_validation_error(exc) from exc
