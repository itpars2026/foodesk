from rest_framework import mixins, viewsets
from rest_framework.permissions import IsAuthenticated

from typing import ClassVar

from core.permissions import HasChangedInitialPassword
from food.models import Drink, Food, MenuCategory, Side
from food.permissions import (
    IsCatalogReaderOrManager,
    IsMenuCategoryAuthorized,
)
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


class MenuCategoryViewSet(CatalogViewSet):
    permission_classes: ClassVar[list] = [
        IsAuthenticated,
        HasChangedInitialPassword,
        IsMenuCategoryAuthorized,
    ]
    queryset = MenuCategory.objects.all().order_by('sort_order', 'id')
    serializer_class = MenuCategorySerializer

    def get_queryset(self):
        queryset = super().get_queryset()

        if self.action == 'partial_update':
            return queryset

        if self.request.query_params.get('include_inactive') == 'true':
            return queryset

        return queryset.filter(is_active=True)
