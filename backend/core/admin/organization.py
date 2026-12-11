from django.contrib import admin

from common.admin.base import JalaliModelAdmin

from ..models import Building, Department


@admin.register(Building)
class BuildingAdmin(JalaliModelAdmin):
    list_display = ('number', 'is_active')
    list_display_links = ('number',)
    list_filter = ('is_active',)
    search_fields = ('number',)
    ordering = ('number',)


@admin.register(Department)
class DepartmentAdmin(JalaliModelAdmin):
    list_display = ('number', 'is_active')
    list_display_links = ('number',)
    list_filter = ('is_active',)
    search_fields = ('number',)
    ordering = ('number',)
