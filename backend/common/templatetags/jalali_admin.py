from django import template

from common.admin.readonly import jalali_readonly_contents
from common.jalali import format_jalali_datetime

register = template.Library()

register.filter(
    'jalali_readonly_contents',
    jalali_readonly_contents,
)


@register.filter
def jalali_datetime(value):
    """Render an admin timestamp in the configured Jalali calendar."""
    if value is None:
        return ''

    return format_jalali_datetime(value)
