"""Batch persistence for validated employee workbook rows."""

from django.contrib.auth.models import Group
from django.core.exceptions import ValidationError
from django.db import IntegrityError, OperationalError, transaction
from django.db.models import Exists, OuterRef, Q
from django.views.decorators.debug import sensitive_variables

from core.models import Building, CustomUser, Department, Profile
from core.permissions import IsHRFoodOrSuperAdmin
from core.roles import EMPLOYEE_ROLE, HR_FOOD_ROLE
from core.services.employee_import_hashing import prepare_password_hashes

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


def _require_import_actor(actor):
    if actor is None or not actor.is_active:
        raise ValidationError('Employee import is not authorized.')
    if actor.is_superuser:
        return
    if (
        actor.must_change_password
        or not actor.groups.filter(name=HR_FOOD_ROLE).exists()
        or not actor.has_perms(('core.add_customuser', 'core.change_customuser'))
    ):
        raise ValidationError('Employee import is not authorized.')


def _locked_import_users(rows, actor_id):
    personnel_numbers = {row.personnel_number for row in rows}
    if actor_id is None:
        return _locked_map(CustomUser, 'username', personnel_numbers), None

    # Lock actor and targets in the same order used by employee group changes.
    locked = list(
        CustomUser.objects.select_for_update()
        .filter(Q(username__in=personnel_numbers) | Q(pk=actor_id))
        .annotate(
            import_has_direct_permissions=Exists(
                CustomUser.objects.filter(pk=OuterRef('pk'), user_permissions__isnull=False),
            ),
        )
        .order_by('pk')
        .prefetch_related('groups')
    )
    actor = next((user for user in locked if user.pk == actor_id), None)
    _require_import_actor(actor)
    return {user.username: user for user in locked if user.username in personnel_numbers}, actor


def _can_import_target(actor, user, row):
    if actor is None or user is None:
        return True
    if actor.pk == user.pk and not row.is_active:
        return False
    return IsHRFoodOrSuperAdmin.can_modify_employee_target(
        actor,
        user,
        roles={group.name for group in user.groups.all()},
        has_direct_permissions=user.import_has_direct_permissions,
    )


@sensitive_variables()
def apply_employee_rows(rows, *, dry_run=False, actor_id=None, on_persist=None):
    """Prepare credentials before acquiring database row locks."""

    rows = tuple(rows)

    # No actor is reserved for the existing trusted local management command.
    # Web/worker callers must supply the authenticated job owner's ID.
    if actor_id is not None:
        _require_import_actor(CustomUser.objects.filter(pk=actor_id).first())

    if dry_run and on_persist is not None:
        raise ValueError('Dry run cannot finalize a job.')
    if dry_run:
        return _persist_employee_rows(rows, dry_run=True, actor_id=actor_id)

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

    password_hashes = prepare_password_hashes(
        rows,
        existing_ids,
        parallel=actor_id is not None and on_persist is not None,
    )

    try:
        return _persist_employee_rows(
            rows,
            existing_ids=existing_ids,
            password_hashes=password_hashes,
            actor_id=actor_id,
            on_persist=on_persist,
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
    actor_id=None,
    on_persist=None,
):
    """Lock, revalidate and persist the entire workbook atomically."""
    users, actor = _locked_import_users(rows, actor_id)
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
        if not _can_import_target(actor, user, row):
            errors.append(prefix + 'Protected account or insufficient permissions.')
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
    if on_persist is not None:
        on_persist(len(rows))
    return len(rows)
