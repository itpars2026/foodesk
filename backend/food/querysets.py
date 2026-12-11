"""Reusable ORM operations for food domain models."""

from django.db import models

from common.querysets import ActiveQuerySet


class ReservationQuerySet(models.QuerySet):
    """Explicit reservation filters preserving all reservation states."""

    def reserved(self):
        return self.filter(status=self.model.Status.RESERVED)

    def cancelled(self):
        return self.filter(status=self.model.Status.CANCELLED)

    def for_user(self, user):
        return self.filter(user=user)

    def on_date(self, day):
        return self.filter(menu__date=day)


class ReservationItemQuerySet(models.QuerySet):
    """Explicit filters for immutable reservation revisions."""

    def current(self):
        return self.filter(is_current=True)

    def historical(self):
        return self.filter(is_current=False)

    def cancelled(self):
        return self.filter(is_cancelled=True)

    def not_cancelled(self):
        return self.filter(is_cancelled=False)

    def active(self):
        return self.current().not_cancelled()


class MenuQuerySet(models.QuerySet):
    """Explicit calendar filters for menus."""

    def on_date(self, day):
        return self.filter(date=day)

    def between(self, start_date, end_date):
        return self.filter(date__range=(start_date, end_date))


class HolidayQuerySet(ActiveQuerySet):
    """Calendar and active-state filters for holidays."""

    def on_date(self, day):
        return self.filter(date=day)

    def between(self, start_date, end_date):
        return self.filter(date__range=(start_date, end_date))


class PricingPeriodQuerySet(models.QuerySet):
    """Explicit monthly pricing period selection."""

    def locked(self):
        return self.filter(is_locked=True)

    def unlocked(self):
        return self.filter(is_locked=False)

    def for_month(self, year, month):
        return self.filter(
            jalali_year=year,
            jalali_month=month,
        )

    def covering_date(self, day):
        return self.filter(
            gregorian_start__lte=day,
            gregorian_end_exclusive__gt=day,
        )


class MonthlyPriceQuerySet(models.QuerySet):
    """Shared read filters for monthly catalog prices."""

    def for_period(self, period):
        return self.filter(period=period)

    def for_period_id(self, period_id):
        return self.filter(period_id=period_id)

    def in_locked_period(self):
        return self.filter(period__is_locked=True)

    def covering_date(self, day):
        return self.filter(
            period__gregorian_start__lte=day,
            period__gregorian_end_exclusive__gt=day,
        )
