from core.models import Building, Department


def profile_options():
    buildings = list(Building.objects.active().order_by('number').values('id', 'number'))
    departments = list(Department.objects.active().order_by('number').values('id', 'number'))
    return buildings, departments
