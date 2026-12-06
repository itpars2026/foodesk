from core.models import Building, Department


def profile_options():
    buildings = list(Building.objects.filter(is_active=True).order_by('number').values('id', 'number'))
    departments = list(Department.objects.filter(is_active=True).order_by('number').values('id', 'number'))
    return buildings, departments
