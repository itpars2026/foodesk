"""Reusable ORM operations for core domain models."""

from django.db import models
from django.db.models import Q

from common.querysets import ActiveQuerySet


class CustomUserQuerySet(ActiveQuerySet):
    """Explicit employee and user selection operations."""

    def with_profile(self):
        return self.select_related('profile')

    def with_employee_details(self):
        """Load employee organization details without per-row queries."""
        return self.select_related(
            'profile',
            'profile__building',
            'profile__department',
        )

    def with_roles(self):
        return self.prefetch_related('groups')

    def search_employees(self, query):
        queryset = self

        for term in query.split():
            queryset = queryset.filter(
                Q(username__icontains=term)
                | Q(profile__personnel_number__icontains=term)
                | Q(first_name__icontains=term)
                | Q(last_name__icontains=term)
            )

        return queryset

    def having_profile(self):
        return self.filter(profile__isnull=False)

    def in_groups(self, names):
        return self.filter(groups__name__in=names).distinct()


class NotificationRecipientQuerySet(models.QuerySet):
    """Explicit recipient and notification visibility filters."""

    def for_user(self, user):
        return self.filter(user=user)

    def unread(self):
        return self.filter(read_at__isnull=True)

    def read(self):
        return self.filter(read_at__isnull=False)

    def visible_at(self, now):
        return self.filter(
            notification__is_active=True,
            notification__starts_at__lte=now,
        ).filter(Q(notification__expires_at__isnull=True) | Q(notification__expires_at__gt=now))


class MonthlySubsidyPreferenceQuerySet(models.QuerySet):
    """Explicit profile and Jalali month selection."""

    def for_profile(self, profile):
        return self.filter(profile=profile)

    def for_month(self, year, month):
        return self.filter(
            jalali_year=year,
            jalali_month=month,
        )
