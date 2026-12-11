from rest_framework import serializers

from django.core.exceptions import ValidationError as DjangoValidationError


class MonthlySubsidyUpdateSerializer(serializers.Serializer):
    jalali_year = serializers.IntegerField(min_value=1)
    jalali_month = serializers.IntegerField(min_value=1, max_value=12)
    receive_subsidy = serializers.BooleanField()

    def create(self, validated_data):

        from core.services.subsidies import set_monthly_subsidy

        try:
            return set_monthly_subsidy(
                self.context['profile'],
                year=validated_data['jalali_year'],
                month=validated_data['jalali_month'],
                receive_subsidy=validated_data['receive_subsidy'],
            )
        except DjangoValidationError as exc:
            raise serializers.ValidationError({'detail': exc.messages}) from exc
