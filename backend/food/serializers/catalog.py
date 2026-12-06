from drf_spectacular.utils import extend_schema_field
from rest_framework import serializers

from django.core.exceptions import ValidationError as DjangoValidationError

from food.models import Drink, Food, Side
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
