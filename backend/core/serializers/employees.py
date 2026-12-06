from rest_framework import serializers

from django.core.exceptions import ValidationError as DjangoValidationError

from core.models import CustomUser
from core.serializers.common import convert_validation_error
from core.services import create_employee, update_employee


class EmployeeSerializer(serializers.ModelSerializer):
    personnel_number = serializers.CharField(source='profile.personnel_number')
    building_number = serializers.CharField(source='profile.building.number', read_only=True, allow_null=True)
    department_number = serializers.CharField(source='profile.department.number', read_only=True, allow_null=True)

    class Meta:
        model = CustomUser
        fields = (
            'id',
            'personnel_number',
            'first_name',
            'last_name',
            'building_number',
            'department_number',
            'is_active',
            'must_change_password',
        )
        read_only_fields = fields


class EmployeeCreateSerializer(serializers.Serializer):
    personnel_number = serializers.CharField(max_length=32)
    national_id = serializers.CharField(
        min_length=10,
        max_length=10,
        write_only=True,
        trim_whitespace=True,
    )
    building_number = serializers.CharField(max_length=5)
    department_number = serializers.CharField(max_length=3)
    is_active = serializers.BooleanField(default=True)

    def create(self, validated_data):
        try:
            return create_employee(**validated_data)
        except DjangoValidationError as exc:
            raise convert_validation_error(exc) from exc

    def to_representation(self, instance):
        return EmployeeSerializer(instance, context=self.context).data


class EmployeeUpdateSerializer(serializers.Serializer):
    personnel_number = serializers.CharField(max_length=32, required=False)
    building_number = serializers.CharField(max_length=32, required=False)
    department_number = serializers.CharField(max_length=32, required=False)
    is_active = serializers.BooleanField(required=False)

    def update(self, instance, validated_data):
        try:
            return update_employee(instance, **validated_data)
        except DjangoValidationError as exc:
            raise convert_validation_error(exc) from exc

    def to_representation(self, instance):
        return EmployeeSerializer(instance, context=self.context).data
