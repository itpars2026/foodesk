from food.models import Menu
from food.serializers import MenuSerializer
from food.views.catalog import CatalogViewSet
from food.views.holidays import HolidayActionsMixin


class MenuViewSet(HolidayActionsMixin, CatalogViewSet):
    queryset = Menu.objects.select_related('food', 'category').all()
    serializer_class = MenuSerializer
