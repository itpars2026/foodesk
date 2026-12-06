from rest_framework import mixins, viewsets
from rest_framework.permissions import IsAuthenticated

from typing import ClassVar

from core.permissions import (
    HasChangedInitialPassword,
    IsCatalogReaderOrManager,
)
from food.models import Drink, Food, MenuCategory, Side
from food.serializers import (
    DrinkSerializer,
    FoodSerializer,
    MenuCategorySerializer,
    SideSerializer,
)


class CatalogViewSet(
    mixins.CreateModelMixin,
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    mixins.UpdateModelMixin,
    viewsets.GenericViewSet,
):
    http_method_names: ClassVar[list] = ['get', 'post', 'patch', 'head', 'options']
    permission_classes: ClassVar[list] = [
        IsAuthenticated,
        HasChangedInitialPassword,
        IsCatalogReaderOrManager,
    ]


class FoodViewSet(CatalogViewSet):
    queryset = Food.objects.all()
    serializer_class = FoodSerializer


class SideViewSet(CatalogViewSet):
    queryset = Side.objects.all()
    serializer_class = SideSerializer


class DrinkViewSet(CatalogViewSet):
    queryset = Drink.objects.all()
    serializer_class = DrinkSerializer


class MenuCategoryViewSet(viewsets.ReadOnlyModelViewSet):
    permission_classes: ClassVar[list] = [IsAuthenticated, HasChangedInitialPassword]
    queryset = MenuCategory.objects.filter(is_active=True).order_by('sort_order', 'id')
    serializer_class = MenuCategorySerializer
