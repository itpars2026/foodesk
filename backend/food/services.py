from rest_framework.exceptions import ValidationError

from django.core.files.base import ContentFile
from django.db import transaction
from django.utils import timezone

from datetime import datetime, time, timedelta
from io import BytesIO
from uuid import uuid4

from PIL import Image, ImageOps, UnidentifiedImageError

from core.models import Building
from food.models import (
    Drink,
    Holiday,
    Menu,
    MenuStatus,
    Reservation,
    ReservationDrinkItem,
    ReservationItem,
    ReservationSideItem,
    Side,
)
from food.validators import validate_catalog_image


def validate_reservation_building(building: Building | None) -> Building:
    if building is None:
        raise ValidationError({'building': 'انتخاب ساختمان الزامی است.'})

    if not isinstance(building, Building):
        raise ValidationError({'building': 'ساختمان انتخاب‌شده معتبر نیست.'})

    if not Building.objects.filter(pk=building.pk, is_active=True).exists():
        raise ValidationError({'building': 'ساختمان انتخاب‌شده فعال یا معتبر نیست.'})

    return building


def _local_now():
    return timezone.localtime(timezone.now(), timezone.get_default_timezone())


def is_working_day(day) -> bool:
    # Friday = 4 in Python's weekday numbering.
    if day.weekday() == 4:
        return False
    return not Holiday.objects.filter(date=day, is_active=True).exists()


def reservation_deadline(menu: Menu, cutoff_hour: int) -> datetime:
    deadline_date = menu.date - timedelta(days=1)

    while not is_working_day(deadline_date):
        deadline_date -= timedelta(days=1)

    return timezone.make_aware(
        datetime.combine(deadline_date, time(hour=cutoff_hour)),
        timezone.get_default_timezone(),
    )


def is_reservation_window_open(menu: Menu, cutoff_hour: int) -> bool:
    if not is_working_day(menu.date):
        return False

    now = _local_now()
    return menu.date >= now.date() and now < reservation_deadline(menu, cutoff_hour)


def validate_reservation_window(menu: Menu, cutoff_hour: int) -> None:
    now = _local_now()

    if not is_working_day(menu.date):
        raise ValidationError({'menu': 'این روز تعطیل است و امکان رزرو غذا وجود ندارد.'})

    if menu.date < now.date():
        raise ValidationError({'menu': 'رزرو برای روزهای گذشته امکان‌پذیر نیست.'})
    if now >= reservation_deadline(menu, cutoff_hour):
        raise ValidationError({'menu': 'مهلت رزرو این روز به پایان رسیده است.'})


class ReservationPricing:
    """Manage current catalog prices and historical snapshots."""

    @staticmethod
    def current(menu: Menu, side: Side | None, drink: Drink | None) -> dict:
        return {
            'food_price': menu.food.total_price,
            'side_price': side.price if side else 0,
            'drink_price': drink.price if drink else 0,
        }

    @staticmethod
    def snapshot(previous: ReservationItem) -> dict:
        return {
            'food_price': previous.food_price,
            'side_price': previous.side_price,
            'drink_price': previous.drink_price,
        }


class ReservationService:
    """Reservation operations with immutable revision history."""

    @classmethod
    def _create_revision(
        cls,
        reservation: Reservation,
        data: dict,
        *,
        cancelled: bool = False,
        holiday_id: int | None = None,
    ) -> ReservationItem:
        previous = reservation.items.select_for_update().filter(is_current=True).first()

        menu = reservation.menu
        side = data.get('side')
        drink = data.get('drink')

        if side is not None and not isinstance(side, Side):
            side = Side.objects.get(pk=side)
        if drink is not None and not isinstance(drink, Drink):
            drink = Drink.objects.get(pk=drink)

        def selections(plural, singular, legacy_product, related_name):
            if plural in data:
                return [(entry[singular], entry['quantity']) for entry in data[plural]]

            if legacy_product is not None:
                quantity = data.get(f'{singular}_quantity', 1)
                return [(legacy_product, quantity)]

            if previous is not None:
                return [
                    (getattr(row, singular), row.quantity)
                    for row in getattr(previous, related_name).select_related(singular).all()
                ]

            return []

        side_selections = selections('sides', 'side', side, 'side_items')
        drink_selections = selections('drinks', 'drink', drink, 'drink_items')

        if cancelled and previous is not None:
            prices = ReservationPricing.snapshot(previous)
            side_rows = [(row.side_id, row.quantity, row.unit_price) for row in previous.side_items.all()]
            drink_rows = [(row.drink_id, row.quantity, row.unit_price) for row in previous.drink_items.all()]
        else:
            prices = ReservationPricing.current(menu, side, drink)
            side_rows = [(product.pk, quantity, product.price) for product, quantity in side_selections]
            drink_rows = [(product.pk, quantity, product.price) for product, quantity in drink_selections]

        if previous is not None:
            previous.is_current = False
            previous.save(update_fields=('is_current', 'datetime_modified'))

        revision = ReservationItem.objects.create(
            reservation=reservation,
            building=data.get('building'),
            building_number_snapshot=data.get('building_number_snapshot'),
            side=side,
            drink=drink,
            **prices,
            food_quantity=data.get('food_quantity', 1),
            side_quantity=data.get('side_quantity', 1) if side else 0,
            drink_quantity=data.get('drink_quantity', 1) if drink else 0,
            is_current=True,
            is_cancelled=cancelled,
            cancelled_by_holiday_id=holiday_id,
        )

        ReservationSideItem.objects.bulk_create(
            [
                ReservationSideItem(
                    reservation_item=revision,
                    side_id=side_id,
                    quantity=quantity,
                    unit_price=unit_price,
                )
                for side_id, quantity, unit_price in side_rows
            ]
        )

        ReservationDrinkItem.objects.bulk_create(
            [
                ReservationDrinkItem(
                    reservation_item=revision,
                    drink_id=drink_id,
                    quantity=quantity,
                    unit_price=unit_price,
                )
                for drink_id, quantity, unit_price in drink_rows
            ]
        )

        return revision

    @classmethod
    @transaction.atomic
    def create(cls, user, rows: list[dict], *, cutoff_hour: int) -> list[Reservation]:
        menus = {
            menu.pk: menu
            for menu in Menu.objects.select_for_update()
            .filter(pk__in=[row['menu'].pk for row in rows])
            .order_by('pk')
            .select_related('food')
        }

        results = []
        for row in rows:
            menu = menus.get(row['menu'].pk)
            if menu is None:
                raise ValidationError({'menu': 'منوی انتخاب‌شده پیدا نشد.'})
            validate_reservation_window(menu, cutoff_hour)
            if menu.status != MenuStatus.AVAILABLE:
                raise ValidationError({'menu': 'این منو برای رزرو در دسترس نیست.'})
            if Reservation.objects.filter(user=user, menu=menu).exists():
                raise ValidationError(
                    {'menu': f'برای منوی {menu.category.name} در تاریخ {menu.date} قبلاً رزرو ثبت شده است.'}
                )
            building = validate_reservation_building(row.get('building'))
            revision_data = {
                **row,
                'building': building,
                'building_number_snapshot': building.number,
            }
            reservation = Reservation.objects.create(user=user, menu=menu)
            cls._create_revision(reservation, revision_data)
            results.append(reservation)
        return results

    @classmethod
    @transaction.atomic
    def revise(cls, reservation: Reservation, data: dict, *, cancelled: bool = False, cutoff_hour: int) -> Reservation:
        # Keep lock ordering consistent with reservation creation
        # and organizational-holiday cancellation: Menu -> Reservation.
        menu = Menu.objects.select_for_update().get(pk=reservation.menu_id)
        reservation = Reservation.objects.select_for_update().select_related('menu__food').get(pk=reservation.pk)
        validate_reservation_window(menu, cutoff_hour)
        previous = reservation.items.filter(is_current=True).first()

        if previous is None:
            raise ValidationError('برای این رزرو نسخه جاری وجود ندارد.')
        if previous.is_cancelled and cancelled:
            raise ValidationError('این رزرو قبلاً لغو شده است.')
        if previous.is_cancelled and reservation.menu.status != MenuStatus.AVAILABLE:
            raise ValidationError({'menu': 'این منو برای رزرو مجدد در دسترس نیست.'})

        side = data.get('side', previous.side)
        drink = data.get('drink', previous.drink)
        side_quantity = data.get('side_quantity', previous.side_quantity)
        drink_quantity = data.get('drink_quantity', previous.drink_quantity)

        if 'side' in data and side is not None and 'side_quantity' not in data and previous.side is None:
            side_quantity = 1
        if 'drink' in data and drink is not None and 'drink_quantity' not in data and previous.drink is None:
            drink_quantity = 1
        if side is None:
            side_quantity = 0
        if drink is None:
            drink_quantity = 0
        if 'side_quantity' in data and side is None and data['side_quantity'] > 0:
            raise ValidationError({'side_quantity': 'برای تعیین تعداد، ابتدا ساید را انتخاب کنید.'})
        if 'drink_quantity' in data and drink is None and data['drink_quantity'] > 0:
            raise ValidationError({'drink_quantity': 'برای تعیین تعداد، ابتدا نوشیدنی را انتخاب کنید.'})

        if cancelled:
            building = previous.building
            building_number_snapshot = previous.building_number_snapshot

        elif 'building' in data:
            building = validate_reservation_building(data['building'])
            building_number_snapshot = building.number
        else:
            building = previous.building
            building_number_snapshot = previous.building_number_snapshot
            if building is None:
                raise ValidationError({'building': 'انتخاب ساختمان الزامی است.'})

        revision_data = {
            'building': building,
            'building_number_snapshot': building_number_snapshot,
            'food_quantity': data.get('food_quantity', previous.food_quantity),
            'side': side,
            'side_quantity': side_quantity,
            'drink': drink,
            'drink_quantity': drink_quantity,
        }

        if 'side' in data and data['side'] is None:
            revision_data['side_quantity'] = 0
        if 'drink' in data and data['drink'] is None:
            revision_data['drink_quantity'] = 0

        if not cancelled:
            if 'sides' in data:
                revision_data['sides'] = data['sides']
                revision_data['side'] = None
                revision_data['side_quantity'] = 0
            elif 'side' in data:
                revision_data['sides'] = [{'side': side, 'quantity': side_quantity}] if side is not None else []

            if 'drinks' in data:
                revision_data['drinks'] = data['drinks']
                revision_data['drink'] = None
                revision_data['drink_quantity'] = 0
            elif 'drink' in data:
                revision_data['drinks'] = [{'drink': drink, 'quantity': drink_quantity}] if drink is not None else []

        cls._create_revision(reservation, revision_data, cancelled=cancelled)
        new_status = Reservation.Status.CANCELLED if cancelled else Reservation.Status.RESERVED

        if reservation.status != new_status:
            reservation.status = new_status
            reservation.save(update_fields=('status', 'datetime_modified'))
        return reservation


@transaction.atomic
def cancel_reservations_for_holiday(day, *, holiday_id: int) -> int:
    """Cancel every active reservation for a closed day."""

    menu_ids = list(Menu.objects.select_for_update().filter(date=day).order_by('pk').values_list('pk', flat=True))

    reservations = (
        Reservation.objects.select_for_update()
        .filter(
            menu_id__in=menu_ids,
            status=Reservation.Status.RESERVED,
        )
        .order_by('pk')
    )

    cancelled_count = 0

    for reservation in reservations:
        previous = reservation.items.select_for_update().filter(is_current=True).first()

        if previous is None:
            raise ValidationError(f'رزرو {reservation.pk} فاقد نسخه جاری است.')

        if previous.is_cancelled:
            raise ValidationError(f'وضعیت رزرو {reservation.pk} ناسازگار است.')

        ReservationService._create_revision(
            reservation,
            {
                'building': previous.building,
                'building_number_snapshot': previous.building_number_snapshot,
                'food_quantity': previous.food_quantity,
                'side': previous.side,
                'side_quantity': previous.side_quantity,
                'drink': previous.drink,
                'drink_quantity': previous.drink_quantity,
            },
            cancelled=True,
            holiday_id=holiday_id,
        )

        reservation.status = Reservation.Status.CANCELLED
        reservation.save(update_fields=('status', 'datetime_modified'))

        cancelled_count += 1

    return cancelled_count


def create_reservations(user, rows: list[dict], *, cutoff_hour: int) -> list[Reservation]:
    return ReservationService.create(user, rows, cutoff_hour=cutoff_hour)


def revise_reservation(
    reservation: Reservation, data: dict, *, cancelled: bool = False, cutoff_hour: int
) -> Reservation:
    return ReservationService.revise(
        reservation,
        data,
        cancelled=cancelled,
        cutoff_hour=cutoff_hour,
    )


def weekly_menus(user, start_date):
    from django.db.models import OuterRef, Subquery

    from food.models import Holiday

    end_date = start_date + timedelta(days=6)

    active_holidays = Holiday.objects.filter(
        date=OuterRef('date'),
        is_active=True,
    )

    return (
        Menu.objects.filter(date__range=(start_date, end_date))
        .annotate(active_holiday_description=Subquery(active_holidays.values('description')[:1]))
        .select_related('food', 'category')
        .prefetch_related(
            'reservations__items',
        )
        .order_by('date', 'category__sort_order', 'category_id')
    )


def prepare_catalog_image(uploaded_file) -> ContentFile:
    """Validate and convert a catalog image to WebP."""

    validate_catalog_image(uploaded_file)

    try:
        uploaded_file.seek(0)

        with Image.open(uploaded_file) as image:
            image.load()
            processed = ImageOps.exif_transpose(image)

            if processed.mode not in ('RGB', 'RGBA'):
                processed = processed.convert('RGBA')

            output = BytesIO()
            processed.save(output, format='WEBP', quality=85, method=6)

        return ContentFile(output.getvalue(), name=f'{uuid4().hex}.webp')

    except (UnidentifiedImageError, OSError, ValueError, Image.DecompressionBombError) as exc:
        raise ValidationError({'image': 'فایل تصویر معتبر یا قابل پردازش نیست.'}) from exc


@transaction.atomic
def restore_reservations_for_cancelled_holiday(
    holiday_id: int,
    *,
    cancelled_by,
) -> int:
    """Deactivate a past holiday and restore only its auto-cancelled reservations."""
    from food.models import (
        Holiday,
        ReservationDrinkItem,
        ReservationSideItem,
    )

    holiday = Holiday.objects.select_for_update().get(pk=holiday_id)

    if not holiday.is_active:
        raise ValidationError('این تعطیلی قبلاً لغو شده است.')

    if holiday.date >= _local_now().date():
        raise ValidationError('لغو تعطیلی فقط برای تاریخ‌های گذشته مجاز است.')

    menu_ids = list(
        Menu.objects.select_for_update().filter(date=holiday.date).order_by('pk').values_list('pk', flat=True)
    )

    reservations = (
        Reservation.objects.select_for_update()
        .filter(
            menu_id__in=menu_ids,
            status=Reservation.Status.CANCELLED,
        )
        .order_by('pk')
    )

    restored_count = 0

    for reservation in reservations:
        previous = reservation.items.select_for_update().filter(is_current=True).first()

        if previous is None:
            raise ValidationError(f'رزرو {reservation.pk} فاقد نسخه جاری است.')

        if not previous.is_cancelled or previous.cancelled_by_holiday_id != holiday.pk:
            continue

        side_rows = list(previous.side_items.values('side_id', 'quantity', 'unit_price'))
        drink_rows = list(previous.drink_items.values('drink_id', 'quantity', 'unit_price'))

        previous.is_current = False
        previous.save(update_fields=('is_current', 'datetime_modified'))

        restored = ReservationItem.objects.create(
            reservation=reservation,
            building_id=previous.building_id,
            building_number_snapshot=previous.building_number_snapshot,
            side_id=previous.side_id,
            drink_id=previous.drink_id,
            food_price=previous.food_price,
            side_price=previous.side_price,
            drink_price=previous.drink_price,
            food_quantity=previous.food_quantity,
            side_quantity=previous.side_quantity,
            drink_quantity=previous.drink_quantity,
            is_current=True,
            is_cancelled=False,
        )

        ReservationSideItem.objects.bulk_create(
            [
                ReservationSideItem(
                    reservation_item=restored,
                    side_id=row['side_id'],
                    quantity=row['quantity'],
                    unit_price=row['unit_price'],
                )
                for row in side_rows
            ]
        )

        ReservationDrinkItem.objects.bulk_create(
            [
                ReservationDrinkItem(
                    reservation_item=restored,
                    drink_id=row['drink_id'],
                    quantity=row['quantity'],
                    unit_price=row['unit_price'],
                )
                for row in drink_rows
            ]
        )

        reservation.status = Reservation.Status.RESERVED
        reservation.save(update_fields=('status', 'datetime_modified'))

        restored_count += 1

    Holiday.objects.filter(pk=holiday.pk, is_active=True).update(
        is_active=False,
        cancelled_by=cancelled_by,
        cancelled_at=timezone.now(),
        datetime_modified=timezone.now(),
    )

    from food.jalali import format_jalali_date
    from food.signals import holiday_deleted

    holiday_id_for_event = holiday.pk
    date_label = format_jalali_date(holiday.date)

    def publish_cancellation():
        holiday_deleted.send(
            sender=Holiday,
            holiday_id=holiday_id_for_event,
            date_label=date_label,
        )

    transaction.on_commit(publish_cancellation)

    return restored_count
