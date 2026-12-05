from drf_spectacular.utils import extend_schema_field
from rest_framework import serializers

from django.conf import settings
from django.core.exceptions import ValidationError as DjangoValidationError

from core.models import Building
from food.models import Drink, Food, Menu, MenuCategory, MenuStatus, Reservation, ReservationItem, Side
from food.services import prepare_catalog_image


class CatalogImageDataSerializer(serializers.Serializer):
    url = serializers.CharField()
    alt = serializers.CharField()


class CatalogImageSerializerMixin:
    @extend_schema_field(CatalogImageDataSerializer)
    def get_image_data(self, obj):
        data = obj.image_data
        return {
            'url': data.url,
            'alt': data.alt,
        }

    def validate_image(self, value):
        if value is None:
            return value

        try:
            return prepare_catalog_image(value)
        except DjangoValidationError as exc:
            raise serializers.ValidationError(exc.messages) from exc


class FoodSerializer(CatalogImageSerializerMixin, serializers.ModelSerializer):
    image_data = serializers.SerializerMethodField()

    total_price = serializers.IntegerField(
        read_only=True,
        min_value=0,
        help_text='Total price in Toman.',
    )

    class Meta:
        model = Food
        fields = (
            'id',
            'name',
            'image',
            'image_data',
            'price',
            'container_price',
            'total_price',
            'datetime_created',
            'datetime_modified',
        )
        read_only_fields = ('total_price', 'datetime_created', 'datetime_modified')


class SideSerializer(CatalogImageSerializerMixin, serializers.ModelSerializer):
    image_data = serializers.SerializerMethodField()

    class Meta:
        model = Side
        fields = ('id', 'name', 'image', 'image_data', 'price', 'datetime_created', 'datetime_modified')
        read_only_fields = ('datetime_created', 'datetime_modified')


class DrinkSerializer(CatalogImageSerializerMixin, serializers.ModelSerializer):
    image_data = serializers.SerializerMethodField()

    class Meta:
        model = Drink
        fields = ('id', 'name', 'image', 'image_data', 'price', 'datetime_created', 'datetime_modified')
        read_only_fields = ('datetime_created', 'datetime_modified')


class MenuCategorySerializer(serializers.ModelSerializer):
    class Meta:
        model = MenuCategory
        fields = ('id', 'name', 'slug', 'sort_order', 'is_active')
        read_only_fields = fields


class MenuSerializer(serializers.ModelSerializer):
    food_name = serializers.CharField(source='food.name', read_only=True)
    category_name = serializers.CharField(source='category.name', read_only=True)
    category_slug = serializers.CharField(source='category.slug', read_only=True)
    food_price = serializers.IntegerField(read_only=True)

    class Meta:
        model = Menu
        fields = (
            'id',
            'date',
            'category',
            'category_name',
            'category_slug',
            'food',
            'food_name',
            'food_price',
            'status',
            'datetime_created',
            'datetime_modified',
        )
        read_only_fields = ('datetime_created', 'datetime_modified')


class DailyReportSerializer(serializers.Serializer):
    category = serializers.CharField(read_only=True)
    date = serializers.DateField(read_only=True)
    food = serializers.CharField(read_only=True)
    reserved_count = serializers.IntegerField(read_only=True)
    cancelled_count = serializers.IntegerField(read_only=True)
    food_quantity = serializers.IntegerField(read_only=True)
    total_toman = serializers.IntegerField(read_only=True)


class ReservationSideInputSerializer(serializers.Serializer):
    side = serializers.PrimaryKeyRelatedField(queryset=Side.objects.all())
    quantity = serializers.IntegerField(min_value=1)


class ReservationDrinkInputSerializer(serializers.Serializer):
    drink = serializers.PrimaryKeyRelatedField(queryset=Drink.objects.all())
    quantity = serializers.IntegerField(min_value=1)


def validate_catalog_selections(attrs, raw_data):
    for plural, singular in (('sides', 'side'), ('drinks', 'drink')):
        if plural not in raw_data:
            continue

        if singular in raw_data or f'{singular}_quantity' in raw_data:
            raise serializers.ValidationError({plural: 'روش قدیمی و جدید انتخاب را هم‌زمان ارسال نکنید.'})

        seen = set()
        for entry in attrs.get(plural, []):
            product_id = entry[singular].pk
            if product_id in seen:
                raise serializers.ValidationError(
                    {plural: 'هر محصول فقط یک بار قابل انتخاب است؛ تعداد را افزایش دهید.'}
                )
            seen.add(product_id)

    return attrs


class ReservationInputSerializer(serializers.Serializer):
    sides = ReservationSideInputSerializer(many=True, required=False)
    drinks = ReservationDrinkInputSerializer(many=True, required=False)
    menu = serializers.PrimaryKeyRelatedField(queryset=Menu.objects.select_related('food').all())
    building = serializers.PrimaryKeyRelatedField(queryset=Building.objects.filter(is_active=True))
    food_quantity = serializers.IntegerField(min_value=1, default=1)
    side = serializers.PrimaryKeyRelatedField(queryset=Side.objects.all(), required=False, allow_null=True)
    side_quantity = serializers.IntegerField(min_value=1, required=False, default=1)
    drink = serializers.PrimaryKeyRelatedField(queryset=Drink.objects.all(), required=False, allow_null=True)
    drink_quantity = serializers.IntegerField(min_value=1, required=False, default=1)

    def to_internal_value(self, data):
        attrs = super().to_internal_value(data)
        return validate_catalog_selections(attrs, data)

    def validate(self, attrs):
        if attrs.get('side') is None:
            attrs['side_quantity'] = 0
        if attrs.get('drink') is None:
            attrs['drink_quantity'] = 0
        return attrs


class ReservationBatchInputSerializer(serializers.Serializer):
    reservations = ReservationInputSerializer(many=True, allow_empty=False)


class ReservationRevisionInputSerializer(serializers.Serializer):
    sides = ReservationSideInputSerializer(many=True, required=False)
    drinks = ReservationDrinkInputSerializer(many=True, required=False)
    building = serializers.PrimaryKeyRelatedField(
        queryset=Building.objects.filter(is_active=True),
        required=False,
    )
    food_quantity = serializers.IntegerField(min_value=1, required=False)
    side = serializers.PrimaryKeyRelatedField(queryset=Side.objects.all(), required=False, allow_null=True)
    side_quantity = serializers.IntegerField(min_value=1, required=False)
    drink = serializers.PrimaryKeyRelatedField(queryset=Drink.objects.all(), required=False, allow_null=True)
    drink_quantity = serializers.IntegerField(min_value=1, required=False)

    def to_internal_value(self, data):
        attrs = super().to_internal_value(data)
        return validate_catalog_selections(attrs, data)


class ReservationSideItemSerializer(serializers.Serializer):
    side = serializers.IntegerField(source='side_id', read_only=True)
    side_name = serializers.CharField(source='side.name', read_only=True)
    quantity = serializers.IntegerField(read_only=True)
    unit_price = serializers.IntegerField(read_only=True)
    total_price = serializers.IntegerField(read_only=True)


class ReservationDrinkItemSerializer(serializers.Serializer):
    drink = serializers.IntegerField(source='drink_id', read_only=True)
    drink_name = serializers.CharField(source='drink.name', read_only=True)
    quantity = serializers.IntegerField(read_only=True)
    unit_price = serializers.IntegerField(read_only=True)
    total_price = serializers.IntegerField(read_only=True)


class ReservationItemSerializer(serializers.ModelSerializer):
    side_items = ReservationSideItemSerializer(many=True, read_only=True)
    drink_items = ReservationDrinkItemSerializer(many=True, read_only=True)
    side_name = serializers.CharField(source='side.name', read_only=True, allow_null=True)
    drink_name = serializers.CharField(source='drink.name', read_only=True, allow_null=True)
    total_price = serializers.IntegerField(read_only=True)

    class Meta:
        model = ReservationItem
        fields = (
            'id',
            'building',
            'building_number_snapshot',
            'side_items',
            'drink_items',
            'side',
            'side_name',
            'drink',
            'drink_name',
            'food_price',
            'side_price',
            'drink_price',
            'food_quantity',
            'side_quantity',
            'drink_quantity',
            'is_current',
            'is_cancelled',
            'total_price',
            'datetime_created',
            'datetime_modified',
        )
        read_only_fields = fields


class ReservationSerializer(serializers.ModelSerializer):
    category = MenuCategorySerializer(source='menu.category', read_only=True)
    menu_date = serializers.DateField(source='menu.date', read_only=True)
    food_name = serializers.CharField(source='menu.food.name', read_only=True)
    current_item = ReservationItemSerializer(read_only=True)
    history = ReservationItemSerializer(source='items', many=True, read_only=True)
    total_price = serializers.IntegerField(read_only=True)

    class Meta:
        model = Reservation
        fields = (
            'id',
            'menu',
            'category',
            'status',
            'menu_date',
            'food_name',
            'current_item',
            'history',
            'total_price',
            'datetime_created',
            'datetime_modified',
        )
        read_only_fields = fields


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
