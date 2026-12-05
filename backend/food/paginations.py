from rest_framework.exceptions import NotFound
from rest_framework.pagination import PageNumberPagination


class HolidayPagination(PageNumberPagination):
    page_size = 5

    def paginate_queryset(self, queryset, request, view=None):
        try:
            return super().paginate_queryset(queryset, request, view)
        except NotFound as exc:
            raise NotFound(
                detail={
                    'code': 'invalid_page',
                    'detail': str(exc.detail),
                }
            ) from exc
