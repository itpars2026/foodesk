"""Core Django signal receivers."""

from core.signals.profiles import (
    create_or_synchronize_profile as create_or_synchronize_profile,
)
from core.signals.roles import (
    provision_roles as provision_roles,
)
