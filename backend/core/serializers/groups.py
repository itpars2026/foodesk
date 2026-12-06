from rest_framework import serializers

from django.contrib.auth.models import Group, Permission
from django.db.models import Q

from core.roles import ASSIGNABLE_PERMISSIONS, ROLE_NAMES


class GroupSerializer(serializers.ModelSerializer):
    permissions = serializers.PrimaryKeyRelatedField(
        queryset=Permission.objects.filter(
            Q(
                content_type__app_label='core',
                codename__in=ASSIGNABLE_PERMISSIONS['core'],
            )
            | Q(
                content_type__app_label='food',
                codename__in=ASSIGNABLE_PERMISSIONS['food'],
            )
        ),
        many=True,
        required=False,
    )
    is_system = serializers.SerializerMethodField()

    class Meta:
        model = Group
        fields = (
            'id',
            'name',
            'permissions',
            'is_system',
        )
        read_only_fields = ('id', 'is_system')

    def get_is_system(self, obj) -> bool:
        return obj.name in ROLE_NAMES

    def validate_name(self, value):
        name = value.strip()

        if not name:
            raise serializers.ValidationError('Group name cannot be empty.')

        if name.casefold() in {role.casefold() for role in ROLE_NAMES} and (
            self.instance is None or self.instance.name != name
        ):
            raise serializers.ValidationError('System group names are reserved.')

        if self.instance and self.instance.name in ROLE_NAMES and name != self.instance.name:
            raise serializers.ValidationError('System groups cannot be renamed.')

        existing = Group.objects.filter(name__iexact=name)

        if self.instance:
            existing = existing.exclude(pk=self.instance.pk)

        if existing.exists():
            raise serializers.ValidationError('A group with this name already exists.')

        return name
