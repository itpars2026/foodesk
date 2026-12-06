from django.contrib import admin

from unfold.admin import ModelAdmin

from core.models import Building, Department


@admin.register(Building)
class BuildingAdmin(ModelAdmin):
    list_display = ('number', 'is_active')
    list_display_links = ('number',)
    list_filter = ('is_active',)
    search_fields = ('number',)
    ordering = ('number',)


@admin.register(Department)
class DepartmentAdmin(ModelAdmin):
    list_display = ('number', 'is_active')
    list_display_links = ('number',)
    list_filter = ('is_active',)
    search_fields = ('number',)
    ordering = ('number',)
