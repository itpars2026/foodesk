from core.models import CustomUser


def group_members(group):
    return (
        CustomUser.objects.filter(groups=group)
        .order_by('username', 'pk')
        .values('id', 'username', 'first_name', 'last_name', 'is_active')
    )
