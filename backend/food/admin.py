from django.contrib import admin

from unfold.contrib.filters.admin import AutocompleteSelectFilter

from common.admin.base import JalaliModelAdmin
from common.admin.display import jalali_column
from common.admin.filters import JalaliDateListFilter
from common.jalali import format_jalali_date
from food.forms import DrinkAdminForm, FoodAdminForm, HolidayAdminForm, SideAdminForm
from food.models import Drink, Food, Holiday, Menu, MenuCategory, Reservation, Side


@admin.register(Food)
class FoodAdmin(JalaliModelAdmin):
    list_display = ('name', 'price', 'container_price', 'total_price', 'jalali_datetime_modified')

    jalali_datetime_modified = jalali_column(Food, 'datetime_modified')
    search_fields = ('name',)
    readonly_fields = ('total_price', 'datetime_created', 'datetime_modified')
    form = FoodAdminForm


@admin.register(Side)
class SideAdmin(JalaliModelAdmin):
    list_display = ('name', 'price', 'jalali_datetime_modified')

    jalali_datetime_modified = jalali_column(Side, 'datetime_modified')
    search_fields = ('name',)
    readonly_fields = ('datetime_created', 'datetime_modified')
    form = SideAdminForm


@admin.register(Drink)
class DrinkAdmin(JalaliModelAdmin):
    list_display = ('name', 'price', 'jalali_datetime_modified')

    jalali_datetime_modified = jalali_column(Drink, 'datetime_modified')
    search_fields = ('name',)
    readonly_fields = ('datetime_created', 'datetime_modified')
    form = DrinkAdminForm


@admin.register(MenuCategory)
class MenuCategoryAdmin(JalaliModelAdmin):
    list_display = ('name', 'slug', 'sort_order', 'is_active')
    list_editable = ('sort_order', 'is_active')
    search_fields = ('name', 'slug')
    readonly_fields = ('datetime_created', 'datetime_modified')


@admin.register(Menu)
class MenuAdmin(JalaliModelAdmin):
    list_display = ('jalali_date', 'category', 'food', 'food_price', 'status', 'jalali_datetime_modified')

    jalali_date = jalali_column(Menu, 'date')
    jalali_datetime_modified = jalali_column(Menu, 'datetime_modified')
    list_filter = ('category', 'status', ('date', JalaliDateListFilter))
    search_fields = ('food__name',)
    autocomplete_fields = ('food', 'category')
    readonly_fields = ('datetime_created', 'datetime_modified')


@admin.register(Reservation)
class ReservationAdmin(JalaliModelAdmin):
    list_display = (
        'id',
        'user',
        'menu',
        'menu_date',
        'status',
        'jalali_datetime_created',
    )

    jalali_datetime_created = jalali_column(Reservation, 'datetime_created')

    list_display_links = ('id', 'user')

    list_filter = (
        ('user', AutocompleteSelectFilter),
        'status',
        ('menu__date', JalaliDateListFilter),
    )

    search_fields = ('user__username',)

    ordering = ('-menu__date', '-id')

    list_select_related = (
        'user',
        'menu__category',
        'menu__food',
    )

    readonly_fields = (
        'datetime_created',
        'datetime_modified',
    )

    menu_date = jalali_column(Reservation, 'menu__date', description='تاریخ غذا')

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False


@admin.register(Holiday)
class HolidayAdmin(JalaliModelAdmin):
    form = HolidayAdminForm

    def has_delete_permission(self, request, obj=None):
        # Holiday records are audit history.
        # Revocation must use the dedicated restoration service.
        return False

    list_display = (
        'jalali_date',
        'description',
        'created_by',
        'jalali_datetime_created',
    )

    jalali_datetime_created = jalali_column(Holiday, 'datetime_created')

    search_fields = (
        'description',
        'created_by__username',
        'created_by__first_name',
        'created_by__last_name',
    )
    list_select_related = ('created_by',)

    ordering = ('date',)

    readonly_fields = (
        'created_by',
        'is_active',
        'cancelled_by',
        'cancelled_at',
        'datetime_created',
        'datetime_modified',
    )

    @admin.display(description='تاریخ تعطیلی', ordering='date')
    def jalali_date(self, obj):
        return format_jalali_date(obj.date)

    def save_model(self, request, obj, form, change):
        if not change:
            obj.created_by = request.user

        super().save_model(request, obj, form, change)
