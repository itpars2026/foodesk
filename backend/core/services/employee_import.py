"""Batch persistence for validated employee workbook rows."""

from django.contrib.auth.models import Group
from django.core.exceptions import ValidationError
from django.db import IntegrityError, OperationalError, transaction
from django.views.decorators.debug import sensitive_variables

from core.models import Building, CustomUser, Department, Profile
from core.roles import EMPLOYEE_ROLE

BATCH_SIZE = 500


def _locked_map(model, field, values):
    return {
        getattr(obj, field): obj
        for obj in model.objects.select_for_update()
        .filter(
            **{f'{field}__in': values},
        )
        .order_by('pk')
    }


def _create_references(model, numbers, existing):
    missing = sorted(numbers - existing.keys())
    if missing:
        # Unique constraints arbitrate concurrent creation of the same reference.
        model.objects.bulk_create(
            [model(number=number) for number in missing],
            batch_size=BATCH_SIZE,
            ignore_conflicts=True,
        )
        existing.update(_locked_map(model, 'number', missing))
    return existing


@sensitive_variables()
def apply_employee_rows(rows, *, dry_run=False):
    """Prepare credentials before acquiring database row locks."""

    rows = tuple(rows)

    if dry_run:
        return _persist_employee_rows(rows, dry_run=True)

    personnel_numbers = {row.personnel_number for row in rows}

    existing_ids = dict(
        CustomUser.objects.filter(
            username__in=personnel_numbers,
        ).values_list('username', 'pk')
    )

    errors = [
        f'Employees!{row.row_number}: national_id is required for new employees'
        for row in rows
        if row.personnel_number not in existing_ids and not row.national_id
    ]

    if errors:
        raise ValidationError(errors)

    password_hashes = {}

    for row in rows:
        if row.personnel_number not in existing_ids:
            user = CustomUser(username=row.personnel_number)
            user.set_password(row.national_id)
            password_hashes[row.personnel_number] = user.password

    try:
        return _persist_employee_rows(
            rows,
            existing_ids=existing_ids,
            password_hashes=password_hashes,
        )
    except (IntegrityError, OperationalError) as exc:
        sqlstate = getattr(exc.__cause__, 'sqlstate', None)

        if sqlstate in {'23505', '40001', '40P01', '55P03'}:
            raise ValidationError(
                'Employee import conflicted with another database operation. '
                'No partial changes were saved. Validate the workbook and retry.'
            ) from None

        raise


@sensitive_variables()
@transaction.atomic
def _persist_employee_rows(
    rows,
    *,
    dry_run=False,
    existing_ids=None,
    password_hashes=None,
):
    """Lock, revalidate and persist the entire workbook atomically."""
    users = _locked_map(CustomUser, 'username', {row.personnel_number for row in rows})
    if existing_ids is not None:
        locked_ids = {username: user.pk for username, user in users.items()}

        if locked_ids != existing_ids:
            raise ValidationError(
                'Employee accounts changed during import preparation. Validate the workbook and retry.'
            )

    profiles = _locked_map(Profile, 'user_id', {user.pk for user in users.values()})
    building_numbers = {row.building_number for row in rows}
    department_numbers = {row.department_number for row in rows}
    buildings = _locked_map(Building, 'number', building_numbers)
    departments = _locked_map(Department, 'number', department_numbers)

    errors = []
    for row in rows:
        user = users.get(row.personnel_number)
        building = buildings.get(row.building_number)
        department = departments.get(row.department_number)
        prefix = f'Employees!{row.row_number}: '
        if user is None and not row.national_id:
            errors.append(prefix + 'national_id is required for new employees')
        if user is not None and user.pk not in profiles:
            errors.append(prefix + 'Existing employee has no profile')
        if building is not None and not building.is_active:
            errors.append(prefix + 'Building is inactive.')
        if department is not None and not department.is_active:
            errors.append(prefix + 'Department is inactive.')
    if errors:
        raise ValidationError(errors)
    if dry_run:
        return len(rows)

    buildings = _create_references(Building, building_numbers, buildings)
    departments = _create_references(Department, department_numbers, departments)
    if any(not obj.is_active for obj in (*buildings.values(), *departments.values())):
        raise ValidationError('An organizational reference is inactive.')

    new_users = []
    changed_users = []
    changed_profiles = []
    new_rows = []
    for row in rows:
        user = users.get(row.personnel_number)
        building_id = buildings[row.building_number].pk
        department_id = departments[row.department_number].pk
        if user is None:
            user = CustomUser(
                username=row.personnel_number,
                first_name=row.first_name,
                last_name=row.last_name,
                is_active=row.is_active,
                must_change_password=True,
            )
            user.password = password_hashes[row.personnel_number]
            new_users.append(user)
            new_rows.append((user, building_id, department_id))
            continue
        values = {'is_active': row.is_active}
        if row.first_name:
            values['first_name'] = row.first_name
        if row.last_name:
            values['last_name'] = row.last_name
        if any(getattr(user, field) != value for field, value in values.items()):
            for field, value in values.items():
                setattr(user, field, value)
            changed_users.append(user)
        profile = profiles[user.pk]
        if (profile.personnel_number, profile.building_id, profile.department_id) != (
            user.username,
            building_id,
            department_id,
        ):
            profile.personnel_number = user.username
            profile.building_id = building_id
            profile.department_id = department_id
            changed_profiles.append(profile)

    if new_users:
        CustomUser.objects.bulk_create(new_users, batch_size=BATCH_SIZE)
        # bulk_create bypasses the project's post_save profile signal.
        Profile.objects.bulk_create(
            [
                Profile(user=user, personnel_number=user.username, building_id=building_id, department_id=department_id)
                for user, building_id, department_id in new_rows
            ],
            batch_size=BATCH_SIZE,
        )
        group, _ = Group.objects.get_or_create(name=EMPLOYEE_ROLE)
        membership = CustomUser.groups.through
        membership.objects.bulk_create(
            [membership(customuser_id=user.pk, group_id=group.pk) for user in new_users], batch_size=BATCH_SIZE
        )
    if changed_users:
        CustomUser.objects.bulk_update(
            changed_users,
            ['first_name', 'last_name', 'is_active'],
            batch_size=BATCH_SIZE,
        )
    if changed_profiles:
        Profile.objects.bulk_update(
            changed_profiles,
            ['personnel_number', 'building', 'department'],
            batch_size=BATCH_SIZE,
        )
    return len(rows)
