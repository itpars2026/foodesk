from rest_framework import serializers

from django.conf import settings

from core.models import EmployeeImportJob


class EmployeeImportUploadSerializer(serializers.Serializer):
    file = serializers.FileField(max_length=255, write_only=True)

    def validate_file(self, value):
        if not value.name.lower().endswith('.xlsx'):
            raise serializers.ValidationError('Only .xlsx files are supported.')
        if value.size > settings.EMPLOYEE_IMPORT_MAX_BYTES:
            raise serializers.ValidationError('Workbook exceeds the size limit.')
        return value


class EmployeeImportJobSerializer(serializers.ModelSerializer):
    errors = serializers.ListField(child=serializers.CharField(), read_only=True)

    class Meta:
        model = EmployeeImportJob
        fields = (
            'id',
            'status',
            'total_rows',
            'processed_rows',
            'errors',
            'created_at',
            'started_at',
            'finished_at',
        )
        read_only_fields = fields
