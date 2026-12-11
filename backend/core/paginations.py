from rest_framework.pagination import CursorPagination, LimitOffsetPagination


class NotificationPagination(LimitOffsetPagination):
    default_limit = 20
    max_limit = 100


class EmployeeSearchPagination(CursorPagination):
    page_size = 20
    page_size_query_param = 'limit'
    max_page_size = 100
    ordering = 'pk'
    cursor_query_param = 'cursor'
