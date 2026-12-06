from rest_framework import serializers

from django.core.exceptions import ValidationError as DjangoValidationError


def convert_validation_error(exc: DjangoValidationError) -> serializers.ValidationError:
    errors = exc.message_dict if hasattr(exc, 'message_dict') else exc.messages
    if isinstance(errors, dict) and 'username' in errors:
        errors['personnel_number'] = errors.pop('username')
    return serializers.ValidationError(errors)
