"""Custom managers preserving Django's standard model behavior."""

from django.contrib.auth.models import UserManager
from django.db import models

from core.querysets import CustomUserQuerySet


class CustomUserManager(UserManager.from_queryset(CustomUserQuerySet)):
    """Django user manager with reusable queryset operations."""


class SiteSettingsManager(models.Manager):
    """Read the singleton site configuration without creating it."""

    def get_config(self):
        return self.filter(pk=1).first()
