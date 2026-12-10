from rest_framework import serializers

from core.models import Building
from food.models import Drink, Menu, Reservation, ReservationItem, Side
from food.serializers.menus import MenuCategorySerializer


class ReservationSideInputSerializer(serializers.Serializer):
    side = serializers.PrimaryKeyRelatedField(queryset=Side.objects.all())
    quantity = serializers.IntegerField(min_value=1, max_value=2147483647)


class ReservationDrinkInputSerializer(serializers.Serializer):
    drink = serializers.PrimaryKeyRelatedField(queryset=Drink.objects.all())
    quantity = serializers.IntegerField(min_value=1, max_value=2147483647)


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
    menu = serializers.PrimaryKeyRelatedField(queryset=Menu.objects.select_related('food').all())
    food_quantity = serializers.IntegerField(min_value=1, max_value=32767, default=1)

    sides = ReservationSideInputSerializer(many=True, required=False)
    side = serializers.PrimaryKeyRelatedField(queryset=Side.objects.all(), required=False, allow_null=True)
    side_quantity = serializers.IntegerField(min_value=1, max_value=32767, required=False, default=1)

    drinks = ReservationDrinkInputSerializer(many=True, required=False)
    drink = serializers.PrimaryKeyRelatedField(queryset=Drink.objects.all(), required=False, allow_null=True)
    drink_quantity = serializers.IntegerField(min_value=1, max_value=32767, required=False, default=1)

    building = serializers.PrimaryKeyRelatedField(queryset=Building.objects.filter(is_active=True))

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
    food_quantity = serializers.IntegerField(min_value=1, max_value=32767, required=False)

    side = serializers.PrimaryKeyRelatedField(queryset=Side.objects.all(), required=False, allow_null=True)
    side_quantity = serializers.IntegerField(min_value=1, max_value=32767, required=False)

    drink = serializers.PrimaryKeyRelatedField(queryset=Drink.objects.all(), required=False, allow_null=True)
    drink_quantity = serializers.IntegerField(min_value=1, max_value=32767, required=False)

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
