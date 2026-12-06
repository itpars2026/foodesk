from rest_framework import serializers

from food.models import Menu, MenuCategory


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
