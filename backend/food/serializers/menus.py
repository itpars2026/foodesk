from rest_framework import serializers

from django.db import connection, transaction

from food.models import Menu, MenuCategory
from food.validators import normalize_category


class MenuCategorySerializer(serializers.ModelSerializer):
    class Meta:
        model = MenuCategory
        fields = ('id', 'name', 'slug', 'sort_order', 'is_active')
        read_only_fields = ('id', 'slug')

    def validate_name(self, value):
        name = ' '.join(value.split())

        if not normalize_category(name):
            raise serializers.ValidationError('نام دسته‌بندی الزامی است.')

        return name

    def validate(self, attrs):
        if 'slug' in self.initial_data:
            raise serializers.ValidationError(
                {
                    'slug': 'شناسه دسته‌بندی قابل تغییر یا تعیین دستی نیست.',
                }
            )

        return attrs

    @staticmethod
    def _lock_category_writes():
        with connection.cursor() as cursor:
            cursor.execute(
                'SELECT pg_advisory_xact_lock(hashtextextended(%s, 0))',
                ['food.menu-category.write'],
            )

    @staticmethod
    def _occupied_aliases(exclude_id=None):
        queryset = MenuCategory.objects.all()

        if exclude_id is not None:
            queryset = queryset.exclude(pk=exclude_id)

        return {normalize_category(value) for pair in queryset.values_list('name', 'slug') for value in pair}

    @staticmethod
    def _validate_unique_name(name, aliases):
        if normalize_category(name) in aliases:
            raise serializers.ValidationError(
                {
                    'name': 'نام دسته‌بندی تکراری یا مبهم است.',
                }
            )

    @transaction.atomic
    def create(self, validated_data):
        self._lock_category_writes()

        aliases = self._occupied_aliases()
        name = validated_data['name']

        self._validate_unique_name(name, aliases)

        table = MenuCategory._meta.db_table
        pk_column = MenuCategory._meta.pk.column

        with connection.cursor() as cursor:
            while True:
                cursor.execute(
                    'SELECT nextval(pg_get_serial_sequence(%s, %s))',
                    [table, pk_column],
                )
                category_id = cursor.fetchone()[0]
                slug = f'c{category_id}'

                if normalize_category(slug) not in aliases and not MenuCategory.objects.filter(pk=category_id).exists():
                    break

        return super().create(
            {
                **validated_data,
                'id': category_id,
                'slug': slug,
            }
        )

    @transaction.atomic
    def update(self, instance, validated_data):
        self._lock_category_writes()

        instance = MenuCategory.objects.select_for_update().get(
            pk=instance.pk,
        )

        if 'name' in validated_data:
            aliases = self._occupied_aliases(
                exclude_id=instance.pk,
            )

            self._validate_unique_name(
                validated_data['name'],
                aliases,
            )

        return super().update(instance, validated_data)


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

    def validate_category(self, category):
        if not category.is_active:
            if self.instance is not None and self.instance.category_id == category.pk:
                return category

            raise serializers.ValidationError('این دسته‌بندی غیرفعال است.')

        return category
