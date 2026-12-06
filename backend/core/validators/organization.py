from __future__ import annotations

from django.core.exceptions import ValidationError

from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from core.models import Building, Department


def validate_reference_number(value: str, *, field_name: str, max_length: int, allow_blank: bool = False) -> str:
    if not isinstance(value, str):
        raise ValidationError({field_name: 'Number must be a string.'})

    number = value.strip()

    if not number and not allow_blank:
        raise ValidationError({field_name: 'This field is required.'})

    if len(number) > max_length:
        raise ValidationError({field_name: f'Number must be at most {max_length} characters.'})

    return number


def validate_building_number(value: str, *, allow_blank: bool = False) -> Building | None:
    number = validate_reference_number(value, field_name='building_number', max_length=5, allow_blank=allow_blank)

    if not number:
        return None

    from core.models import Building

    building = Building.objects.filter(number=number).first()

    if building is None:
        raise ValidationError({'building_number': 'Building does not exist.'})

    if not building.is_active:
        raise ValidationError({'building_number': 'Building is inactive.'})

    return building


def validate_department_number(value: str, *, allow_blank: bool = False) -> Department | None:
    number = validate_reference_number(value, field_name='department_number', max_length=3, allow_blank=allow_blank)

    if not number:
        return None

    from core.models import Department

    department = Department.objects.filter(number=number).first()

    if department is None:
        raise ValidationError({'department_number': 'Department does not exist.'})

    if not department.is_active:
        raise ValidationError({'department_number': 'Department is inactive.'})

    return department
