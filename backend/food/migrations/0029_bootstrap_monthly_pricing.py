"""Bootstrap verified legacy prices for Azar 1405."""

from django.contrib.auth.hashers import make_password
from django.db import migrations
from django.db.models import F, Q
from django.utils import timezone

from datetime import date
import logging
from typing import ClassVar

logger = logging.getLogger(__name__)

YEAR = 1405
MONTH = 9

START = date(2026, 11, 22)
END = date(2026, 12, 22)

MAX_PRICE = 2**53 - 1

SYSTEM_USERNAME = 'monthly-pricing-bootstrap'


def require(condition, message):
    if not condition:
        raise RuntimeError(f'Monthly pricing bootstrap blocked: {message}')


def validate_amount(value):
    require(
        type(value) is int and 0 <= value <= MAX_PRICE,
        'Invalid catalog price',
    )


def bootstrap_monthly_pricing(apps, schema_editor):
    connection = schema_editor.connection
    alias = connection.alias

    require(
        connection.in_atomic_block,
        'Atomic transaction required',
    )

    Food = apps.get_model('food', 'Food')
    Side = apps.get_model('food', 'Side')
    Drink = apps.get_model('food', 'Drink')
    Menu = apps.get_model('food', 'Menu')

    Reservation = apps.get_model('food', 'Reservation')
    Revision = apps.get_model('food', 'ReservationItem')

    SideItem = apps.get_model('food', 'ReservationSideItem')

    DrinkItem = apps.get_model('food', 'ReservationDrinkItem')

    Period = apps.get_model('food', 'PricingPeriod')

    FoodPrice = apps.get_model('food', 'FoodPrice')
    SidePrice = apps.get_model('food', 'SidePrice')
    DrinkPrice = apps.get_model('food', 'DrinkPrice')

    Audit = apps.get_model('food', 'PricingAuditLog')

    User = Audit._meta.get_field('actor').remote_field.model

    with connection.cursor() as cursor:
        cursor.execute("SET LOCAL lock_timeout = '10s'")

        cursor.execute("""
            LOCK TABLE
                public.food_food,
                public.food_side,
                public.food_drink,
                public.food_menu,
                public.food_reservation,
                public.food_reservationitem,
                public.food_reservationsideitem,
                public.food_reservationdrinkitem,
                public.food_pricingperiod,
                public.food_foodprice,
                public.food_sideprice,
                public.food_drinkprice
            IN SHARE ROW EXCLUSIVE MODE
        """)

    reservations = Reservation.objects.using(alias)

    require(
        not reservations.exclude(
            menu__date__gte=START,
            menu__date__lt=END,
        ).exists(),
        'Reservation history outside verified month',
    )

    menus = Menu.objects.using(alias).filter(
        date__gte=START,
        date__lt=END,
    )

    if not menus.exists():
        logger.info('MONTHLY_BOOTSTRAP=SKIPPED_NO_LEGACY_MENUS')
        return

    require(
        not Period.objects.using(alias)
        .filter(
            jalali_year=YEAR,
            jalali_month=MONTH,
        )
        .exists(),
        'Target period already exists',
    )

    # Validate legacy menu prices against the catalog.
    require(
        not menus.filter(Q(food_price__isnull=True) | ~Q(food_price=F('food__total_price'))).exists(),
        'Legacy menu food price mismatch',
    )

    revisions = Revision.objects.using(alias).filter(
        reservation__menu__date__gte=START,
        reservation__menu__date__lt=END,
    )

    # Include historical and cancelled revisions.
    require(
        not revisions.exclude(food_price=F('reservation__menu__food__total_price')).exists(),
        'Reservation food snapshot mismatch',
    )

    require(
        not revisions.filter(
            side_id__isnull=False,
        )
        .exclude(
            side_price=F('side__price'),
        )
        .exists(),
        'Legacy side snapshot mismatch',
    )

    require(
        not revisions.filter(
            drink_id__isnull=False,
        )
        .exclude(
            drink_price=F('drink__price'),
        )
        .exists(),
        'Legacy drink snapshot mismatch',
    )

    require(
        not SideItem.objects.using(alias)
        .filter(
            reservation_item__reservation__menu__date__gte=START,
            reservation_item__reservation__menu__date__lt=END,
        )
        .exclude(
            unit_price=F('side__price'),
        )
        .exists(),
        'Side item snapshot mismatch',
    )

    require(
        not DrinkItem.objects.using(alias)
        .filter(
            reservation_item__reservation__menu__date__gte=START,
            reservation_item__reservation__menu__date__lt=END,
        )
        .exclude(
            unit_price=F('drink__price'),
        )
        .exists(),
        'Drink item snapshot mismatch',
    )

    # Freeze catalog prices only after validation.
    foods = list(
        Food.objects.using(alias)
        .order_by('pk')
        .values(
            'price',
            'container_price',
            food_id=F('pk'),
        )
    )

    sides = list(
        Side.objects.using(alias)
        .order_by('pk')
        .values(
            'price',
            side_id=F('pk'),
        )
    )

    drinks = list(
        Drink.objects.using(alias)
        .order_by('pk')
        .values(
            'price',
            drink_id=F('pk'),
        )
    )

    require(bool(foods), 'Empty food catalog')

    for row in foods:
        validate_amount(row['price'])
        validate_amount(row['container_price'])
        validate_amount(row['price'] + row['container_price'])

    for row in sides + drinks:
        validate_amount(row['price'])

    users = User.objects.using(alias)

    require(
        not users.filter(username=SYSTEM_USERNAME).exists(),
        'System actor username already exists',
    )

    # An inactive audit identity, not a real administrator.
    actor = users.create(
        username=SYSTEM_USERNAME,
        password=make_password(None),
        is_active=False,
        is_staff=False,
        is_superuser=False,
        must_change_password=False,
    )

    period = Period.objects.using(alias).create(
        jalali_year=YEAR,
        jalali_month=MONTH,
    )

    period.refresh_from_db(using=alias)

    require(
        period.gregorian_start == START and period.gregorian_end_exclusive == END,
        'Unexpected Jalali month boundaries',
    )

    for model, rows in (
        (FoodPrice, foods),
        (SidePrice, sides),
        (DrinkPrice, drinks),
    ):
        model.objects.using(alias).bulk_create(
            [model(period_id=period.pk, **row) for row in rows],
            batch_size=500,
        )

    locked_at = timezone.now()

    updated = (
        Period.objects.using(alias)
        .filter(
            pk=period.pk,
            is_locked=False,
        )
        .update(
            is_locked=True,
            locked_at=locked_at,
            locked_by_id=actor.pk,
            datetime_modified=locked_at,
        )
    )

    require(updated == 1, 'Period lock failed')

    Audit.objects.using(alias).create(
        period_id=period.pk,
        actor_id=actor.pk,
        action='import',
        before={},
        after={
            'jalali_year': YEAR,
            'jalali_month': MONTH,
            'is_locked': True,
            'locked_at': locked_at.isoformat(),
            'locked_by': actor.pk,
            'foods': foods,
            'sides': sides,
            'drinks': drinks,
        },
        reason=(
            'migration:0029; source:validated legacy catalog; '
            'menu and reservation snapshot prices verified; '
            'food/container split sourced from catalog'
        ),
    )

    logger.info(
        'MONTHLY_BOOTSTRAP=SUCCESS '
        f'period={YEAR}/{MONTH:02d} '
        f'foods={len(foods)} '
        f'sides={len(sides)} '
        f'drinks={len(drinks)}'
    )


class Migration(migrations.Migration):
    atomic = True

    dependencies: ClassVar[list] = [
        ('food', '0028_enforce_current_revision'),
    ]

    operations: ClassVar[list] = [
        migrations.RunPython(
            bootstrap_monthly_pricing,
        ),
    ]
