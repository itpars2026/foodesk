from django.core.exceptions import ValidationError
from django.db import transaction

from core.models import Building, CustomUser, Department, Profile
from core.services.common import UNSET


@transaction.atomic
def update_profile_preferences(
    user: CustomUser,
    *,
    building: Building | object = UNSET,
    department: Department | object = UNSET,
) -> Profile:

    profile = Profile.objects.select_for_update().get(user=user)
    changed_fields = []

    if building is not UNSET:
        if not building.is_active:
            raise ValidationError({'building': 'Building is inactive.'})

        profile.building = building
        changed_fields.append('building')

    if department is not UNSET:
        if not department.is_active:
            raise ValidationError({'department': 'Department is inactive.'})

        profile.department = department
        changed_fields.append('department')

    if changed_fields:
        profile.save(update_fields=changed_fields)

    return profile
