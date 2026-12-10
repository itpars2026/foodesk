"""API contracts for monthly pricing management."""

from rest_framework import serializers

from food.models import PricingAuditLog, PricingPeriod
from food.validators import MAX_PRICE, MAX_PRICING_YEAR


class PricingPeriodCreateSerializer(serializers.Serializer):
    year = serializers.IntegerField(
        min_value=1,
        max_value=MAX_PRICING_YEAR,
    )

    month = serializers.IntegerField(
        min_value=1,
        max_value=12,
    )


class MonthlyFoodPriceInputSerializer(serializers.Serializer):
    food_id = serializers.IntegerField(min_value=1)

    price = serializers.IntegerField(
        min_value=0,
        max_value=MAX_PRICE,
    )

    container_price = serializers.IntegerField(
        min_value=0,
        max_value=MAX_PRICE,
    )

    def validate(self, attrs):
        if attrs['price'] + attrs['container_price'] > MAX_PRICE:
            raise serializers.ValidationError(
                {'price': 'مجموع قیمت غذا و ظرف خارج از محدوده مجاز است.'},
            )

        return attrs


class MonthlySidePriceSerializer(serializers.Serializer):
    side_id = serializers.IntegerField(min_value=1)

    price = serializers.IntegerField(
        min_value=0,
        max_value=MAX_PRICE,
    )


class MonthlyDrinkPriceSerializer(serializers.Serializer):
    drink_id = serializers.IntegerField(min_value=1)

    price = serializers.IntegerField(
        min_value=0,
        max_value=MAX_PRICE,
    )


class MonthlyFoodPriceOutputSerializer(
    MonthlyFoodPriceInputSerializer,
):
    total_price = serializers.IntegerField(
        read_only=True,
    )


class PricingPeriodUpdateSerializer(serializers.Serializer):
    foods = MonthlyFoodPriceInputSerializer(
        many=True,
        required=False,
    )

    sides = MonthlySidePriceSerializer(
        many=True,
        required=False,
    )

    drinks = MonthlyDrinkPriceSerializer(
        many=True,
        required=False,
    )

    def validate(self, attrs):
        if not any(attrs.values()):
            raise serializers.ValidationError(
                'حداقل یک قیمت برای ثبت یا اصلاح ارسال کنید.',
            )

        return attrs


class PricingPeriodUnlockSerializer(serializers.Serializer):
    reason = serializers.CharField(
        max_length=2000,
        allow_blank=False,
        trim_whitespace=True,
    )


class PricingPeriodSerializer(serializers.ModelSerializer):
    has_reservations = serializers.BooleanField(
        read_only=True,
    )

    class Meta:
        model = PricingPeriod

        fields = (
            'id',
            'jalali_year',
            'jalali_month',
            'gregorian_start',
            'gregorian_end_exclusive',
            'is_locked',
            'locked_at',
            'locked_by',
            'has_reservations',
            'datetime_created',
            'datetime_modified',
        )

        read_only_fields = fields


class PricingPeriodDetailSerializer(PricingPeriodSerializer):
    foods = MonthlyFoodPriceOutputSerializer(
        many=True,
        read_only=True,
    )

    sides = MonthlySidePriceSerializer(
        many=True,
        read_only=True,
    )

    drinks = MonthlyDrinkPriceSerializer(
        many=True,
        read_only=True,
    )

    class Meta(PricingPeriodSerializer.Meta):
        fields = (
            *PricingPeriodSerializer.Meta.fields,
            'foods',
            'sides',
            'drinks',
        )

        read_only_fields = fields


class PricingAuditLogSerializer(serializers.ModelSerializer):
    class Meta:
        model = PricingAuditLog

        fields = (
            'id',
            'period',
            'actor',
            'action',
            'before',
            'after',
            'reason',
            'datetime_created',
        )

        read_only_fields = fields


class PricingOperationResultSerializer(serializers.Serializer):
    id = serializers.IntegerField(read_only=True)


class MonthlyWorkbookUploadSerializer(serializers.Serializer):
    file = serializers.FileField(
        allow_empty_file=False,
    )

    def validate_file(self, value):
        if not value.name.lower().endswith('.xlsx'):
            raise serializers.ValidationError('فقط فایل اکسل با پسوند xlsx مجاز است.')

        if value.size > 5 * 1024 * 1024:
            raise serializers.ValidationError('حجم فایل نباید بیشتر از \u06f5 مگابایت باشد.')

        return value


class MonthlyWorkbookImportSerializer(
    MonthlyWorkbookUploadSerializer,
):
    preview_token = serializers.CharField(
        max_length=2048,
        trim_whitespace=False,
    )

    sha256 = serializers.RegexField(
        regex=r'^[a-f0-9]{64}$',
        max_length=64,
    )


class MonthlyWorkbookResultSerializer(serializers.Serializer):
    preview_token = serializers.CharField(required=False)
    sha256 = serializers.CharField()
    dry_run = serializers.BooleanField()
    menus_created = serializers.IntegerField(min_value=0)
    menus_unchanged = serializers.IntegerField(min_value=0)
    foods = serializers.IntegerField(min_value=0)
    sides = serializers.IntegerField(min_value=0)
    drinks = serializers.IntegerField(min_value=0)
