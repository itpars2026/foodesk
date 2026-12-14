from drf_spectacular.utils import extend_schema_field
from rest_framework import serializers

from django.core.exceptions import ValidationError as DjangoValidationError

from core.models import Building, CustomUser, Department
from core.permissions import IsHRFoodOrSuperAdmin
from core.roles import EMPLOYEE_ROLE, VIEWER_ROLE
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
    first_name = serializers.CharField(max_length=150, required=False, allow_blank=True)
    last_name = serializers.CharField(max_length=150, required=False, allow_blank=True)

    def create(self, validated_data):
        try:
            return create_employee(**validated_data)
        except DjangoValidationError as exc:
            raise convert_validation_error(exc) from exc

    def to_representation(self, instance):
        return EmployeeSerializer(instance, context=self.context).data


class EmployeeUpdateSerializer(serializers.Serializer):
    first_name = serializers.CharField(
        max_length=150,
        required=False,
        allow_blank=True,
    )
    last_name = serializers.CharField(
        max_length=150,
        required=False,
        allow_blank=True,
    )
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


class EmployeeSearchQuerySerializer(serializers.Serializer):
    q = serializers.CharField(
        required=False,
        allow_blank=True,
        max_length=100,
        default='',
    )


class EmployeeCapabilitiesSerializer(serializers.Serializer):
    can_edit = serializers.BooleanField(read_only=True)
    can_reset_password = serializers.BooleanField(read_only=True)
    can_manage_viewer_role = serializers.BooleanField(read_only=True)
    can_manage_groups = serializers.BooleanField(read_only=True)


class EmployeeSearchSerializer(EmployeeSerializer):
    roles = serializers.SerializerMethodField()
    capabilities = serializers.SerializerMethodField()

    class Meta(EmployeeSerializer.Meta):
        fields = (*EmployeeSerializer.Meta.fields, 'roles', 'capabilities')
        read_only_fields = fields

    def get_roles(self, obj) -> list[str]:
        return sorted(group.name for group in obj.groups.all())

    @extend_schema_field(EmployeeCapabilitiesSerializer)
    def get_capabilities(self, obj):
        actions = self.context.get('employee_actions')
        request = self.context.get('request')

        if not actions or request is None:
            return {
                'can_edit': False,
                'can_reset_password': False,
                'can_manage_viewer_role': False,
                'can_manage_groups': False,
            }

        user = request.user
        roles = set(self.get_roles(obj))
        has_direct_permissions = getattr(obj, 'has_direct_employee_permissions', True)

        target_allowed = IsHRFoodOrSuperAdmin.can_modify_employee_target(
            user,
            obj,
            roles=roles,
            has_direct_permissions=has_direct_permissions,
        )
        other_user = user.pk != obj.pk

        regular_employee = (
            EMPLOYEE_ROLE in roles
            and not (roles - {EMPLOYEE_ROLE, VIEWER_ROLE})
            and not obj.is_staff
            and not obj.is_superuser
            and not has_direct_permissions
        )

        return {
            'can_edit': actions['partial_update'] and target_allowed,
            'can_reset_password': actions['reset_password'] and target_allowed and other_user,
            'can_manage_viewer_role': (actions['viewer_role'] and target_allowed and other_user and regular_employee),
            'can_manage_groups': IsHRFoodOrSuperAdmin.can_manage_employee_groups(
                user,
                obj,
                has_direct_permissions=has_direct_permissions,
            ),
        }


class EmployeeSearchPageSerializer(serializers.Serializer):
    next = serializers.URLField(
        read_only=True,
        allow_null=True,
    )
    previous = serializers.URLField(
        read_only=True,
        allow_null=True,
    )
    results = EmployeeSearchSerializer(
        many=True,
        read_only=True,
    )


class EmployeePasswordResetSerializer(serializers.Serializer):
    new_password = serializers.CharField(
        write_only=True,
        trim_whitespace=False,
        max_length=128,
    )

    confirm_password = serializers.CharField(
        write_only=True,
        trim_whitespace=False,
        max_length=128,
    )

    def validate(self, attrs):
        if attrs['new_password'] != attrs['confirm_password']:
            raise serializers.ValidationError(
                {
                    'confirm_password': 'Passwords do not match.',
                }
            )

        return attrs


class EmployeeViewerRoleUpdateSerializer(serializers.Serializer):
    enabled = serializers.BooleanField()

    def to_internal_value(self, data):
        if not isinstance(data, dict):
            raise serializers.ValidationError(
                {
                    'non_field_errors': [
                        'A JSON object is required.',
                    ],
                }
            )

        if set(data.keys()) - {'enabled'}:
            raise serializers.ValidationError(
                {
                    'non_field_errors': [
                        'Unexpected role management fields.',
                    ],
                }
            )

        if 'enabled' not in data:
            raise serializers.ValidationError(
                {
                    'enabled': 'This field is required.',
                }
            )

        if not isinstance(data['enabled'], bool):
            raise serializers.ValidationError(
                {
                    'enabled': 'A JSON boolean is required.',
                }
            )

        return super().to_internal_value(data)


class EmployeeViewerRoleResponseSerializer(serializers.Serializer):
    id = serializers.IntegerField(read_only=True)

    roles = serializers.ListField(
        child=serializers.CharField(),
        read_only=True,
    )


class BuildingCreateSerializer(serializers.ModelSerializer):
    class Meta:
        model = Building
        fields = ('id', 'number')
        read_only_fields = ('id',)


class DepartmentCreateSerializer(serializers.ModelSerializer):
    class Meta:
        model = Department
        fields = ('id', 'number')
        read_only_fields = ('id',)


class EmployeeGroupsUpdateSerializer(serializers.Serializer):
    add_group_ids = serializers.ListField(child=serializers.IntegerField(min_value=1), max_length=200)
    remove_group_ids = serializers.ListField(child=serializers.IntegerField(min_value=1), max_length=200)

    def to_internal_value(self, data):
        if not isinstance(data, dict) or set(data) != {'add_group_ids', 'remove_group_ids'}:
            raise serializers.ValidationError(
                {'non_field_errors': ['Exactly add_group_ids and remove_group_ids are required.']}
            )
        for ids in data.values():
            if not isinstance(ids, list) or any(type(value) is not int for value in ids):
                raise serializers.ValidationError({'non_field_errors': ['Group IDs must be integer lists.']})
        return super().to_internal_value(data)

    def validate(self, attrs):
        add = attrs['add_group_ids']
        remove = attrs['remove_group_ids']
        if len(add) != len(set(add)) or len(remove) != len(set(remove)) or set(add) & set(remove):
            raise serializers.ValidationError('Duplicate or conflicting group IDs.')
        return attrs


class EmployeeGroupOptionSerializer(serializers.Serializer):
    id = serializers.IntegerField(read_only=True)
    name = serializers.CharField(read_only=True)
    selected = serializers.BooleanField(read_only=True)
    removable = serializers.BooleanField(read_only=True)


class EmployeeGroupsResponseSerializer(serializers.Serializer):
    id = serializers.IntegerField(read_only=True)
    groups = EmployeeGroupOptionSerializer(many=True, read_only=True)
