"""Shared helpers for food application tests."""


def prepare_monthly_prices(*menus):
    """Create and lock catalog-based test prices before reservations."""

    from django.contrib.auth import get_user_model
    from django.db import transaction

    from datetime import date

    import jdatetime

    from food.models import PricingPeriod
    from food.services.monthly_pricing import MonthlyPricingService

    months = {
        (jalali_date.year, jalali_date.month)
        for menu in menus
        for jalali_date in (
            jdatetime.date.fromgregorian(
                date=date.fromisoformat(menu.date) if isinstance(menu.date, str) else menu.date,
            ),
        )
    }

    if not months:
        return {}

    with transaction.atomic():
        actor, _ = get_user_model().objects.get_or_create(
            username='monthly-pricing-fixture-admin',
            defaults={
                'is_superuser': True,
                'is_staff': True,
                'is_active': True,
                'must_change_password': False,
            },
        )

        periods = {}

        for year, month in sorted(months):
            if PricingPeriod.objects.filter(
                jalali_year=year,
                jalali_month=month,
            ).exists():
                raise AssertionError(f'Test pricing period {year}/{month} already exists.')

            period = MonthlyPricingService.create_period(
                year=year,
                month=month,
                actor=actor,
            )

            MonthlyPricingService.copy_catalog(
                period_id=period.pk,
                actor=actor,
            )

            periods[(year, month)] = MonthlyPricingService.lock_period(
                period_id=period.pk,
                actor=actor,
            )

        return periods
