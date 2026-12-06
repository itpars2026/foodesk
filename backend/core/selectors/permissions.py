from django.contrib.auth.models import Permission
from django.db.models import Q

from core.roles import ASSIGNABLE_PERMISSIONS


def assignable_permissions():
    return (
        Permission.objects.filter(
            Q(
                content_type__app_label='core',
                codename__in=ASSIGNABLE_PERMISSIONS['core'],
            )
            | Q(
                content_type__app_label='food',
                codename__in=ASSIGNABLE_PERMISSIONS['food'],
            )
        )
        .select_related('content_type')
        .order_by(
            'content_type__app_label',
            'content_type__model',
            'codename',
        )
    )
