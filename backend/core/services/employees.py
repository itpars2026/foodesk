from django.contrib.auth.models import Group
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.db import transaction
from django.views.decorators.debug import sensitive_variables

from core.models import CustomUser, Profile
from core.roles import EMPLOYEE_ROLE, VIEWER_ROLE
from core.services.common import UNSET
from core.validators import (
    normalize_personnel_number,
    validate_building_number,
    validate_department_number,
    validate_national_id,
)


@transaction.atomic
def create_employee(
    *,
    personnel_number: str,
    national_id: str,
    building_number: str,
    department_number: str,
    is_active: bool = True,
    first_name: str = '',
    last_name: str = '',
) -> CustomUser:

    personnel_number = normalize_personnel_number(personnel_number)
    national_id = validate_national_id(national_id)

    building = validate_building_number(building_number)
    department = validate_department_number(department_number)

    employee = CustomUser(
        username=personnel_number,
        is_active=is_active,
        must_change_password=True,
        first_name=first_name.strip(),
        last_name=last_name.strip(),
    )

    employee.set_password(national_id)
    employee.full_clean()
    employee.save()

    profile = employee.profile
    profile.personnel_number = personnel_number
    profile.building = building
    profile.department = department
    profile.full_clean()
    profile.save()

    employee.groups.add(Group.objects.get_or_create(name=EMPLOYEE_ROLE)[0])

    return employee


@transaction.atomic
def update_employee(
    employee: CustomUser,
    *,
    first_name: str | object = UNSET,
    last_name: str | object = UNSET,
    personnel_number: str | object = UNSET,
    building_number: str | object = UNSET,
    department_number: str | object = UNSET,
    is_active: bool | object = UNSET,
) -> CustomUser:

    employee = CustomUser.objects.select_for_update().get(pk=employee.pk)

    profile = Profile.objects.select_for_update().get(user=employee)

    if personnel_number is not UNSET:
        employee.username = normalize_personnel_number(str(personnel_number))

    if first_name is not UNSET:
        employee.first_name = str(first_name).strip()

    if last_name is not UNSET:
        employee.last_name = str(last_name).strip()

    if is_active is not UNSET:
        employee.is_active = bool(is_active)

    employee.full_clean()
    employee.save()

    if building_number is not UNSET:
        number = str(building_number).strip()
        current_number = profile.building.number if profile.building_id else ''

        if number != current_number:
            profile.building = validate_building_number(number)

    if department_number is not UNSET:
        number = str(department_number).strip()
        current_number = profile.department.number if profile.department_id else ''

        if number != current_number:
            profile.department = validate_department_number(number)

    profile.personnel_number = employee.username
    profile.full_clean()
    profile.save()

    return employee


@transaction.atomic
@sensitive_variables()
def reset_employee_password(
    employee: CustomUser,
    *,
    new_password: str,
) -> CustomUser:
    employee = CustomUser.objects.select_for_update().get(
        pk=employee.pk,
    )

    if new_password == employee.username:
        raise ValidationError(
            {
                'new_password': 'Password cannot equal personnel number.',
            }
        )

    if employee.check_password(new_password):
        raise ValidationError(
            {
                'new_password': 'New password must differ from current password.',
            }
        )

    try:
        validate_password(new_password, user=employee)
    except ValidationError as exc:
        raise ValidationError(
            {
                'new_password': exc.messages,
            }
        ) from exc

    employee.set_password(new_password)
    employee.must_change_password = True
    employee.auth_version += 1

    employee.save(
        update_fields=[
            'password',
            'must_change_password',
            'auth_version',
        ],
    )

    return employee


@transaction.atomic
def update_employee_viewer_role(
    employee: CustomUser,
    *,
    enabled: bool,
) -> tuple[CustomUser, bool]:
    employee = CustomUser.objects.select_for_update().get(
        pk=employee.pk,
    )

    roles = set(
        employee.groups.values_list('name', flat=True),
    )

    if EMPLOYEE_ROLE not in roles:
        raise ValidationError(
            {
                'enabled': 'The target user must have the Employee role.',
            }
        )

    if employee.is_staff or employee.is_superuser:
        raise ValidationError(
            {
                'enabled': 'Protected accounts cannot be managed here.',
            }
        )

    if roles - {EMPLOYEE_ROLE, VIEWER_ROLE}:
        raise ValidationError(
            {
                'enabled': 'Protected roles cannot be managed here.',
            }
        )

    if employee.user_permissions.exists():
        raise ValidationError(
            {
                'enabled': 'Accounts with direct permissions are protected.',
            }
        )

    currently_enabled = VIEWER_ROLE in roles

    if enabled == currently_enabled:
        return employee, False

    viewer_group = Group.objects.get(name=VIEWER_ROLE)

    if enabled:
        employee.groups.add(viewer_group)
    else:
        employee.groups.remove(viewer_group)

    return employee, True
