from rest_framework import serializers

from core.models import Building
from food.models import Drink, Menu, Reservation, ReservationItem, Side
from food.serializers.menus import MenuCategorySerializer


class _BatchPrimaryKeyRelatedField(serializers.PrimaryKeyRelatedField):
    """Reuse related objects loaded for one batch validation."""

    def to_internal_value(self, data):
        lookup = getattr(self.root, '_batch_related_objects', None)

        if lookup is None:
            return super().to_internal_value(data)

        queryset = self.get_queryset()
        objects = lookup.get(queryset.model)

        if objects is None:
            return super().to_internal_value(data)

        if self.pk_field is not None:
            return super().to_internal_value(data)

        if isinstance(data, bool):
            self.fail('incorrect_type', data_type=type(data).__name__)

        if isinstance(data, int):
            key = data
        elif isinstance(data, str):
            try:
                key = int(data)
            except ValueError:
                return super().to_internal_value(data)
        else:
            return super().to_internal_value(data)

        try:
            return objects[key]
        except KeyError:
            self.fail('does_not_exist', pk_value=data)


class ReservationSideInputSerializer(serializers.Serializer):
    side = _BatchPrimaryKeyRelatedField(queryset=Side.objects.all())
    quantity = serializers.IntegerField(min_value=1, max_value=2147483647)


class ReservationDrinkInputSerializer(serializers.Serializer):
    drink = _BatchPrimaryKeyRelatedField(queryset=Drink.objects.all())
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
    menu = _BatchPrimaryKeyRelatedField(queryset=Menu.objects.select_related('food').all())
    food_quantity = serializers.IntegerField(min_value=1, max_value=32767, default=1)

    sides = ReservationSideInputSerializer(many=True, required=False)
    side = _BatchPrimaryKeyRelatedField(queryset=Side.objects.all(), required=False, allow_null=True)
    side_quantity = serializers.IntegerField(min_value=1, max_value=32767, required=False, default=1)

    drinks = ReservationDrinkInputSerializer(many=True, required=False)
    drink = _BatchPrimaryKeyRelatedField(queryset=Drink.objects.all(), required=False, allow_null=True)
    drink_quantity = serializers.IntegerField(min_value=1, max_value=32767, required=False, default=1)

    building = _BatchPrimaryKeyRelatedField(queryset=Building.objects.active())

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

    def to_internal_value(self, data):
        if not isinstance(data, dict):
            return super().to_internal_value(data)

        rows = data.get('reservations')

        if not isinstance(rows, list) or not rows:
            return super().to_internal_value(data)

        fields = self.fields['reservations'].child.fields

        related = {
            'menu': fields['menu'],
            'building': fields['building'],
            'side': fields['side'],
            'drink': fields['drink'],
        }

        ids = {name: set() for name in related}

        def collect(name, value):
            if isinstance(value, bool):
                return

            if isinstance(value, int):
                key = value
            elif isinstance(value, str):
                try:
                    key = int(value)
                except ValueError:
                    return
            else:
                return

            if -(2**63) <= key <= 2**63 - 1:
                ids[name].add(key)

        for row in rows:
            if not isinstance(row, dict):
                continue

            for name in related:
                collect(name, row.get(name))

            for plural, singular in (
                ('sides', 'side'),
                ('drinks', 'drink'),
            ):
                entries = row.get(plural)

                if not isinstance(entries, list):
                    continue

                for entry in entries:
                    if isinstance(entry, dict):
                        collect(singular, entry.get(singular))

        lookup = {}

        for name, field in related.items():
            queryset = field.get_queryset()
            lookup[queryset.model] = queryset.in_bulk(ids[name])

        self._batch_related_objects = lookup

        try:
            return super().to_internal_value(data)
        finally:
            del self._batch_related_objects


class ReservationRevisionInputSerializer(serializers.Serializer):
    sides = ReservationSideInputSerializer(many=True, required=False)
    drinks = ReservationDrinkInputSerializer(many=True, required=False)
    building = serializers.PrimaryKeyRelatedField(
        queryset=Building.objects.active(),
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


class _ReservationHistoryReadProjection:
    """Expose one explicitly prefetched reservation read snapshot."""

    def __init__(self, reservation):
        self._reservation = reservation
        self.items = reservation.history_read_items
        self.current_item = next(
            (item for item in self.items if item.is_current),
            None,
        )

    def __getattr__(self, name):
        return getattr(self._reservation, name)

    @property
    def total_price(self):
        if self._reservation.status == Reservation.Status.CANCELLED:
            return 0

        if self.current_item is None or self.current_item.is_cancelled:
            return 0

        return self.current_item.total_price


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

    def to_representation(self, instance):
        if hasattr(instance, 'history_read_items'):
            instance = _ReservationHistoryReadProjection(instance)
        return super().to_representation(instance)
