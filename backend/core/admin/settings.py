from django.contrib import admin

from common.admin.base import JalaliModelAdmin

from ..models import SiteSettings


@admin.register(SiteSettings)
class SiteSettingsAdmin(JalaliModelAdmin):
    fields = (
        'site_name',
        'site_name_en',
        'site_description',
        'logo',
        'favicon',
    )
    list_display = ('site_name', 'site_name_en')

    def has_module_permission(self, request):
        return request.user.is_active and request.user.is_superuser

    def has_view_permission(self, request, obj=None):
        return request.user.is_active and request.user.is_superuser

    def has_add_permission(self, request):
        return request.user.is_active and request.user.is_superuser and not SiteSettings.objects.exists()

    def has_change_permission(self, request, obj=None):
        return request.user.is_active and request.user.is_superuser

    def has_delete_permission(self, request, obj=None):
        return False
