"""
Query-parameter parsing helpers. Malformed client input must produce a 400 with a clear
message, never a 500 from a database lookup with an invalid UUID or date.
"""
import uuid
from datetime import date, datetime

from rest_framework.exceptions import ValidationError


def uuid_param(request, name):
    """Optional UUID query parameter -> uuid.UUID | None (400 if malformed)."""
    raw = request.query_params.get(name)
    if not raw:
        return None
    try:
        return uuid.UUID(str(raw))
    except ValueError:
        raise ValidationError({name: "Must be a valid UUID."})


def date_param(request, name):
    """Optional YYYY-MM-DD query parameter -> date | None (400 if malformed)."""
    raw = request.query_params.get(name)
    if not raw:
        return None
    try:
        return datetime.strptime(raw, '%Y-%m-%d').date()
    except ValueError:
        raise ValidationError({name: "Must be a valid date in YYYY-MM-DD format."})


def int_param(request, name, default, minimum, maximum):
    """Optional bounded integer query parameter (400 if malformed or out of range)."""
    raw = request.query_params.get(name)
    if raw in (None, ''):
        return default
    try:
        value = int(raw)
    except ValueError:
        raise ValidationError({name: "Must be an integer."})
    if not (minimum <= value <= maximum):
        raise ValidationError({name: f"Must be between {minimum} and {maximum}."})
    return value
