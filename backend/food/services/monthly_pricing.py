"""Transactional management of independent monthly catalog prices."""

from rest_framework.exceptions import PermissionDenied, ValidationError

from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import transaction
from django.db.models import F
from django.utils import timezone

from food.models import (
    Drink,
    DrinkPrice,
    Food,
    FoodPrice,
    Menu,
    PricingAuditLog,
    PricingPeriod,
    Reservation,
    Side,
    SidePrice,
)
from food.validators import (
    MAX_PRICE as MAX_PRICE,
    validate_price,
    validate_pricing_period,
)


class MonthlyPriceConflict(ValidationError):
    def __init__(self, *, year, month, conflicts):
        self.year = year
        self.month = month
        self.conflicts = conflicts

        super().__init__('Conflicting monthly price')


class MonthlyPricingService:
    """Manage monthly prices without modifying catalog or reservation history."""

    @staticmethod
    def _require_permission(actor, permission: str) -> None:
        if (
            not actor
            or not actor.is_authenticated
            or not actor.is_active
            or getattr(actor, 'must_change_password', False)
            or not actor.has_perm(f'food.{permission}')
        ):
            raise PermissionDenied('دسترسی لازم برای مدیریت قیمت‌ها را ندارید.')  # noqa: RUF001

    @classmethod
    def authorize_import(cls, actor) -> None:
        cls._require_permission(actor, 'manage_monthly_pricing')

    @staticmethod
    def validate_period(year: object, month: object) -> None:
        try:
            validate_pricing_period(year, month)
        except DjangoValidationError as exc:
            raise ValidationError(exc.messages[0]) from exc

    @staticmethod
    def _validate_price(value: object) -> int:
        try:
            return validate_price(value)
        except DjangoValidationError as exc:
            raise ValidationError(exc.messages[0]) from exc

    @staticmethod
    def _get_period_for_update(period_id: int) -> PricingPeriod:
        try:
            return PricingPeriod.objects.select_for_update().get(pk=period_id)
        except PricingPeriod.DoesNotExist as exc:
            raise ValidationError('دوره قیمت‌گذاری پیدا نشد.') from exc

    @staticmethod
    def _has_reservations(period: PricingPeriod) -> bool:
        return Reservation.objects.filter(
            menu__date__gte=period.gregorian_start,
            menu__date__lt=period.gregorian_end_exclusive,
        ).exists()

    @classmethod
    def _ensure_editable(cls, period: PricingPeriod) -> None:
        if period.is_locked:
            raise ValidationError('قیمت‌های این ماه قفل شده‌اند.')

        if cls._has_reservations(period):
            raise ValidationError('این ماه دارای سابقه رزرو است و قیمت‌های آن قابل تغییر نیست.')

    @staticmethod
    def snapshot(period: PricingPeriod) -> dict:
        return {
            'jalali_year': period.jalali_year,
            'jalali_month': period.jalali_month,
            'is_locked': period.is_locked,
            'locked_at': (period.locked_at.isoformat() if period.locked_at is not None else None),
            'locked_by': period.locked_by_id,
            'foods': list(
                period.food_prices.order_by('food_id').values(
                    'food_id',
                    'price',
                    'container_price',
                )
            ),
            'sides': list(
                period.side_prices.order_by('side_id').values(
                    'side_id',
                    'price',
                )
            ),
            'drinks': list(
                period.drink_prices.order_by('drink_id').values(
                    'drink_id',
                    'price',
                )
            ),
        }

    @classmethod
    def _audit(cls, period, actor, action, before, *, reason=''):
        after = cls.snapshot(period)

        if before == after:
            return

        PricingAuditLog.objects.create(
            period=period,
            actor=actor,
            action=action,
            before=before,
            after=after,
            reason=reason,
        )

    @classmethod
    @transaction.atomic
    def create_period(cls, *, year: int, month: int, actor) -> PricingPeriod:
        cls._require_permission(actor, 'manage_monthly_pricing')
        cls.validate_period(year, month)

        period, created = PricingPeriod.objects.get_or_create(
            jalali_year=year,
            jalali_month=month,
        )

        if not created:
            raise ValidationError('دوره قیمت‌گذاری این ماه قبلاً ایجاد شده است.')

        cls._ensure_editable(period)

        cls._audit(
            period,
            actor,
            PricingAuditLog.Action.CREATE,
            {},
        )

        return period

    @classmethod
    def _validate_rows(
        cls,
        rows,
        *,
        catalog,
        id_field,
        with_container=False,
    ):
        if not isinstance(rows, (list, tuple)):
            raise ValidationError('فهرست قیمت‌ها معتبر نیست.')  # noqa: RUF001

        result = []
        seen = set()

        expected_keys = {id_field, 'price'}

        if with_container:
            expected_keys.add('container_price')

        for row in rows:
            if not isinstance(row, dict) or set(row) != expected_keys:
                raise ValidationError('ساختار اطلاعات قیمت معتبر نیست.')

            product_id = row[id_field]

            if type(product_id) is not int or product_id <= 0:
                raise ValidationError('شناسه محصول معتبر نیست.')

            if product_id in seen:
                raise ValidationError('قیمت تکراری برای یک محصول ارسال شده است.')

            seen.add(product_id)

            values = {
                id_field: product_id,
                'price': cls._validate_price(row['price']),
            }

            if with_container:
                container_price = cls._validate_price(row['container_price'])

                cls._validate_price(values['price'] + container_price)

                values['container_price'] = container_price

            result.append(values)

        existing_ids = set(
            catalog.objects.filter(pk__in=seen).values_list(
                'pk',
                flat=True,
            )
        )

        if existing_ids != seen:
            raise ValidationError('یک یا چند محصول در کاتالوگ وجود ندارد.')

        return result

    @staticmethod
    def _upsert_rows(
        period: PricingPeriod,
        model,
        rows: list[dict[str, int]],
        *,
        id_field: str,
    ) -> None:
        if not rows:
            return

        update_fields = ['price', 'datetime_modified']

        if model is FoodPrice:
            update_fields.append('container_price')

        model.objects.bulk_create(
            [model(period=period, **row) for row in rows],
            update_conflicts=True,
            update_fields=update_fields,
            unique_fields=[
                'period',
                id_field.removesuffix('_id'),
            ],
            batch_size=500,
        )

    @classmethod
    def _apply_prices(
        cls,
        period,
        *,
        foods=(),
        sides=(),
        drinks=(),
    ):
        food_rows = cls._validate_rows(
            foods,
            catalog=Food,
            id_field='food_id',
            with_container=True,
        )

        side_rows = cls._validate_rows(
            sides,
            catalog=Side,
            id_field='side_id',
        )

        drink_rows = cls._validate_rows(
            drinks,
            catalog=Drink,
            id_field='drink_id',
        )

        cls._upsert_rows(
            period,
            FoodPrice,
            food_rows,
            id_field='food_id',
        )

        cls._upsert_rows(
            period,
            SidePrice,
            side_rows,
            id_field='side_id',
        )

        cls._upsert_rows(
            period,
            DrinkPrice,
            drink_rows,
            id_field='drink_id',
        )

    @classmethod
    @transaction.atomic
    def set_prices(
        cls,
        *,
        period_id,
        actor,
        foods=(),
        sides=(),
        drinks=(),
    ):
        cls._require_permission(actor, 'manage_monthly_pricing')

        period = cls._get_period_for_update(period_id)

        cls._ensure_editable(period)

        before = cls.snapshot(period)

        cls._apply_prices(
            period,
            foods=foods,
            sides=sides,
            drinks=drinks,
        )

        cls._audit(
            period,
            actor,
            PricingAuditLog.Action.UPDATE,
            before,
        )

        return period

    @classmethod
    @transaction.atomic
    def import_prices(
        cls,
        *,
        year: int,
        month: int,
        actor,
        foods=(),
        sides=(),
        drinks=(),
    ) -> PricingPeriod:
        """Import missing monthly prices without overwriting existing ones."""

        cls._require_permission(actor, 'manage_monthly_pricing')
        cls.validate_period(year, month)

        period, created = PricingPeriod.objects.get_or_create(
            jalali_year=year,
            jalali_month=month,
        )

        period = cls._get_period_for_update(period.pk)

        if created:
            cls._ensure_editable(period)
            cls._audit(
                period,
                actor,
                PricingAuditLog.Action.CREATE,
                {},
            )

        before = cls.snapshot(period)

        pending = {}
        conflicts = []

        for key, catalog, id_field, with_container in (
            ('foods', Food, 'food_id', True),
            ('sides', Side, 'side_id', False),
            ('drinks', Drink, 'drink_id', False),
        ):
            incoming = {
                'foods': foods,
                'sides': sides,
                'drinks': drinks,
            }[key]

            rows = cls._validate_rows(
                incoming,
                catalog=catalog,
                id_field=id_field,
                with_container=with_container,
            )

            existing = {row[id_field]: row for row in before[key]}

            missing = []

            for row in rows:
                product_id = row[id_field]
                previous = existing.get(product_id)

                if previous is None:
                    missing.append(row)
                    continue

                fields = ('price', 'container_price') if with_container else ('price',)

                for field in fields:
                    if previous[field] == row[field]:
                        continue

                    conflicts.append(
                        {
                            'kind': key,
                            'product_id': product_id,
                            'field': field,
                            'existing_price': previous[field],
                            'uploaded_price': row[field],
                        }
                    )

            pending[key] = missing

        if conflicts:
            raise MonthlyPriceConflict(
                year=year,
                month=month,
                conflicts=conflicts,
            )

        if not any(pending.values()):
            return period

        cls._ensure_editable(period)

        cls._apply_prices(
            period,
            **pending,
        )

        cls._audit(
            period,
            actor,
            PricingAuditLog.Action.IMPORT,
            before,
        )

        return period

    @staticmethod
    def _ensure_empty(period: PricingPeriod) -> None:
        if period.food_prices.exists() or period.side_prices.exists() or period.drink_prices.exists():
            raise ValidationError('برای جلوگیری از بازنویسی قیمت‌ها، کپی فقط در دوره خالی مجاز است.')  # noqa: RUF001

    @classmethod
    @transaction.atomic
    def copy_catalog(cls, *, period_id: int, actor) -> PricingPeriod:
        cls._require_permission(actor, 'manage_monthly_pricing')

        period = cls._get_period_for_update(period_id)

        cls._ensure_editable(period)
        cls._ensure_empty(period)

        before = cls.snapshot(period)

        cls._apply_prices(
            period,
            foods=list(
                Food.objects.order_by('pk').values(
                    'price',
                    'container_price',
                    food_id=F('pk'),
                )
            ),
            sides=list(
                Side.objects.order_by('pk').values(
                    'price',
                    side_id=F('pk'),
                )
            ),
            drinks=list(
                Drink.objects.order_by('pk').values(
                    'price',
                    drink_id=F('pk'),
                )
            ),
        )

        cls._audit(
            period,
            actor,
            PricingAuditLog.Action.COPY,
            before,
            reason='catalog',
        )

        return period

    @classmethod
    @transaction.atomic
    def copy_previous_month(cls, *, period_id: int, actor) -> PricingPeriod:
        cls._require_permission(actor, 'manage_monthly_pricing')

        try:
            target = PricingPeriod.objects.get(pk=period_id)
        except PricingPeriod.DoesNotExist as exc:
            raise ValidationError('دوره مقصد پیدا نشد.') from exc

        year = target.jalali_year
        month = target.jalali_month

        previous_year, previous_month = (year - 1, 12) if month == 1 else (year, month - 1)

        source_id = (
            PricingPeriod.objects.filter(
                jalali_year=previous_year,
                jalali_month=previous_month,
            )
            .values_list('pk', flat=True)
            .first()
        )

        if source_id is None:
            raise ValidationError('دوره قیمت‌گذاری ماه قبل وجود ندارد.')

        # Always acquire multiple period locks in ascending PK order.
        periods = {
            period.pk: period
            for period in PricingPeriod.objects.select_for_update().filter(pk__in=(source_id, period_id)).order_by('pk')
        }

        if source_id not in periods or period_id not in periods:
            raise ValidationError('دوره مبدأ یا مقصد پیدا نشد.')

        source = periods[source_id]
        target = periods[period_id]

        cls._ensure_editable(target)
        cls._ensure_empty(target)

        if not source.is_locked:
            raise ValidationError('ابتدا قیمت‌های ماه قبل باید تأیید و قفل شوند.')

        before = cls.snapshot(target)
        source_prices = cls.snapshot(source)

        cls._apply_prices(
            target,
            foods=source_prices['foods'],
            sides=source_prices['sides'],
            drinks=source_prices['drinks'],
        )

        cls._audit(
            target,
            actor,
            PricingAuditLog.Action.COPY,
            before,
            reason=f'previous-month:{source}',
        )

        return target

    @classmethod
    @transaction.atomic
    def lock_period(cls, *, period_id: int, actor) -> PricingPeriod:
        cls._require_permission(actor, 'lock_monthly_pricing')

        period = cls._get_period_for_update(period_id)

        if period.is_locked:
            return period

        cls._ensure_editable(period)

        if not period.food_prices.exists():
            raise ValidationError('جدول قیمت غذاهای این ماه خالی است.')

        menu_food_ids = set(
            Menu.objects.filter(
                date__gte=period.gregorian_start,
                date__lt=period.gregorian_end_exclusive,
            ).values_list('food_id', flat=True)
        )

        priced_food_ids = set(
            period.food_prices.values_list(
                'food_id',
                flat=True,
            )
        )

        if menu_food_ids - priced_food_ids:
            raise ValidationError('قیمت یک یا چند غذای منوی این ماه تعریف نشده است.')

        before = cls.snapshot(period)

        period.is_locked = True
        period.locked_at = timezone.now()
        period.locked_by = actor

        period.save(
            update_fields=(
                'is_locked',
                'locked_at',
                'locked_by',
                'datetime_modified',
            )
        )

        cls._audit(
            period,
            actor,
            PricingAuditLog.Action.LOCK,
            before,
        )

        return period

    @classmethod
    @transaction.atomic
    def unlock_period(cls, *, period_id: int, actor, reason: str) -> PricingPeriod:
        if (
            not actor
            or not actor.is_authenticated
            or not actor.is_active
            or not actor.is_superuser
            or getattr(actor, 'must_change_password', False)
        ):
            raise PermissionDenied('فقط مدیر ارشد سامانه مجاز به باز کردن قفل است.')

        period = cls._get_period_for_update(period_id)

        if cls._has_reservations(period):
            raise ValidationError('به دلیل وجود سابقه رزرو، باز کردن قفل این ماه مجاز نیست.')

        if not period.is_locked:
            return period

        if not isinstance(reason, str) or not reason.strip():
            raise ValidationError('ثبت علت باز کردن قفل الزامی است.')

        before = cls.snapshot(period)

        period.is_locked = False
        period.locked_at = None
        period.locked_by = None

        period.save(
            update_fields=(
                'is_locked',
                'locked_at',
                'locked_by',
                'datetime_modified',
            )
        )

        cls._audit(
            period,
            actor,
            PricingAuditLog.Action.UNLOCK,
            before,
            reason=reason.strip(),
        )

        return period
