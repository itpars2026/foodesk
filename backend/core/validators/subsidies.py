def validate_subsidy_change(year, month, receive_subsidy, *, now=None):
    from django.core.exceptions import ValidationError

    from core.services.subsidies import can_change_subsidy

    if type(receive_subsidy) is not bool:
        raise ValidationError('وضعیت یارانه نامعتبر است.')

    if not can_change_subsidy(year, month, now=now):
        raise ValidationError('مهلت تغییر وضعیت یارانه به پایان رسیده است.')
