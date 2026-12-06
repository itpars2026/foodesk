from rest_framework.exceptions import ValidationError

from django.db import transaction

from core.models import Building
from food.models import (
    Drink,
    Menu,
    MenuStatus,
    Reservation,
    ReservationDrinkItem,
    ReservationItem,
    ReservationSideItem,
    Side,
)
from food.services.deadlines import validate_reservation_window
from food.services.pricing import ReservationPricing


def validate_reservation_building(building: Building | None) -> Building:
    if building is None:
        raise ValidationError({'building': 'انتخاب ساختمان الزامی است.'})

    if not isinstance(building, Building):
        raise ValidationError({'building': 'ساختمان انتخاب‌شده معتبر نیست.'})

    if not Building.objects.filter(pk=building.pk, is_active=True).exists():
        raise ValidationError({'building': 'ساختمان انتخاب‌شده فعال یا معتبر نیست.'})

    return building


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
