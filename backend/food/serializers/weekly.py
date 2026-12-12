from rest_framework import serializers

from django.conf import settings

from food.models import Menu, MenuStatus
from food.serializers.menus import MenuCategorySerializer
from food.serializers.reservations import ReservationSerializer
from food.validators import MAX_PRICE, MAX_PRICING_YEAR


class WeeklyMenuSerializer(serializers.ModelSerializer):
    category = MenuCategorySerializer(read_only=True)
    status = serializers.ChoiceField(
        source='effective_status',
        choices=MenuStatus.choices,
        read_only=True,
    )
    can_reserve = serializers.SerializerMethodField()
    is_holiday = serializers.SerializerMethodField()
    holiday_description = serializers.SerializerMethodField()
    food_name = serializers.CharField(source='food.name', read_only=True)
    food_image = serializers.ImageField(source='food.image', read_only=True)
    food_image_data = serializers.SerializerMethodField()
    food_price = serializers.IntegerField(
        source='monthly_food_price',
        read_only=True,
        allow_null=True,
    )

    pricing_status = serializers.ChoiceField(
        choices=(
            'ready',
            'period_missing',
            'period_unlocked',
            'price_missing',
        ),
        read_only=True,
    )

    reservation = serializers.SerializerMethodField()

    class Meta:
        model = Menu
        fields = (
            'id',
            'date',
            'category',
            'food_name',
            'food_image',
            'food_image_data',
            'food_price',
            'pricing_status',
            'reservation',
            'can_reserve',
            'status',
            'is_holiday',
            'holiday_description',
        )

    def get_food_image_data(self, obj):
        data = obj.food.image_data
        return {
            'url': data.url,
            'alt': data.alt,
        }

    def get_reservation(self, menu):
        reservations = getattr(menu, 'weekly_user_reservations', None)
        if reservations is None:
            reservations = menu.reservations.all()

        reservation = next((item for item in reservations if item.user_id == self.context['request'].user.pk), None)
        return ReservationSerializer(reservation, context=self.context).data if reservation else None

    def get_is_holiday(self, menu):
        return menu.effective_status == MenuStatus.HOLIDAY

    def get_holiday_description(self, menu):
        from food.models import Holiday

        if hasattr(menu, 'active_holiday_description'):
            return menu.active_holiday_description

        return Holiday.objects.filter(date=menu.date, is_active=True).values_list('description', flat=True).first()

    def get_can_reserve(self, menu):
        from food.services import is_reservation_window_open

        if not self.context.get('can_modify_reservations', True):
            return False

        if 'weekly_reservation_windows' in self.context:
            return (
                menu.pricing_status == 'ready'
                and menu.effective_status == MenuStatus.AVAILABLE
                and self.context['weekly_reservation_windows'].get(menu.date, False)
            )

        return (
            menu.pricing_status == 'ready'
            and menu.effective_status == MenuStatus.AVAILABLE
            and is_reservation_window_open(menu, settings.RESERVATION_CUTOFF_HOUR)
        )


class MonthlyReservationPricingQuerySerializer(serializers.Serializer):
    year = serializers.IntegerField(
        min_value=1,
        max_value=MAX_PRICING_YEAR,
    )

    month = serializers.IntegerField(
        min_value=1,
        max_value=12,
    )


class MonthlyCatalogPriceSerializer(serializers.Serializer):
    id = serializers.IntegerField(min_value=1)

    price = serializers.IntegerField(
        min_value=0,
        max_value=MAX_PRICE,
    )


class MonthlyReservationPricingSerializer(serializers.Serializer):
    jalali_year = serializers.IntegerField()
    jalali_month = serializers.IntegerField()

    pricing_status = serializers.ChoiceField(
        choices=(
            'ready',
            'period_missing',
            'period_unlocked',
        ),
    )

    sides = MonthlyCatalogPriceSerializer(many=True)
    drinks = MonthlyCatalogPriceSerializer(many=True)
