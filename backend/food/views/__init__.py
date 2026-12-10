from food.views.catalog import (
    CatalogViewSet,
    DrinkViewSet,
    FoodViewSet,
    MenuCategoryViewSet,
    SideViewSet,
)
from food.views.menus import MenuViewSet
from food.views.monthly_pricing import MonthlyPricingViewSet
from food.views.reports import DailyReportViewSet
from food.views.reservations import ReservationViewSet

__all__ = [
    'CatalogViewSet',
    'DailyReportViewSet',
    'DrinkViewSet',
    'FoodViewSet',
    'MenuCategoryViewSet',
    'MenuViewSet',
    'MonthlyPricingViewSet',
    'ReservationViewSet',
    'SideViewSet',
]
