from django.apps import AppConfig


class FoodConfig(AppConfig):
    default_auto_field = 'django.db.models.BigAutoField'
    name = 'food'

    def ready(self):
        from . import receivers  # noqa: F401
        from .notifications import holidays  # noqa: F401
