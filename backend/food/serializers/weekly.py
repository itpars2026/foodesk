from rest_framework import serializers

from django.conf import settings

from food.models import Menu, MenuStatus
from food.serializers.menus import MenuCategorySerializer
from food.serializers.reservations import ReservationSerializer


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
        source='food.total_price',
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

        return menu.effective_status == MenuStatus.AVAILABLE and is_reservation_window_open(
            menu, settings.RESERVATION_CUTOFF_HOUR
        )
