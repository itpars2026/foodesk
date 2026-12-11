from django.contrib import admin
from django.contrib.auth.admin import UserAdmin

from unfold.forms import AdminPasswordChangeForm, UserChangeForm, UserCreationForm

from common.admin.base import JalaliModelAdmin

from ..models import CustomUser, Profile


@admin.register(CustomUser)
class CustomUserAdmin(UserAdmin, JalaliModelAdmin):
    form = UserChangeForm
    add_form = UserCreationForm
    change_password_form = AdminPasswordChangeForm

    fieldsets = (*UserAdmin.fieldsets, ('Initial password', {'fields': ('must_change_password',)}))
    search_fields = ('username',)


@admin.register(Profile)
class ProfileAdmin(JalaliModelAdmin):
    list_display = (
        'personnel_number',
        'user',
        'building',
        'department',
    )
    search_fields = ('personnel_number',)
    list_select_related = ('user', 'building', 'department')
