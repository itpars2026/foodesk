"""Reusable queryset operations shared across applications."""

from django.db import models


class ActiveQuerySet(models.QuerySet):
    """Explicit active-state filters without hiding inactive records."""

    def active(self):
        return self.filter(is_active=True)

    def inactive(self):
        return self.filter(is_active=False)
