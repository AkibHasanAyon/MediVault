"""
Query-parameter parsing helpers. Malformed client input must produce a 400 with a clear
message, never a 500 from a database lookup with an invalid UUID or date.
"""
import uuid
from datetime import date, datetime

from rest_framework.exceptions import ValidationError
from apps.common.i18n import tr


def uuid_param(request, name):
    """Optional UUID query parameter -> uuid.UUID | None (400 if malformed)."""
    raw = request.query_params.get(name)
    if not raw:
        return None
    try:
        return uuid.UUID(str(raw))
    except ValueError:
        raise ValidationError({name: tr("Must be a valid UUID.")})


def date_param(request, name):
    """Optional YYYY-MM-DD query parameter -> date | None (400 if malformed)."""
    raw = request.query_params.get(name)
    if not raw:
        return None
    try:
        return datetime.strptime(raw, '%Y-%m-%d').date()
    except ValueError:
        raise ValidationError({name: tr("Must be a valid date in YYYY-MM-DD format.")})


def int_param(request, name, default, minimum, maximum):
    """Optional bounded integer query parameter (400 if malformed or out of range)."""
    raw = request.query_params.get(name)
    if raw in (None, ''):
        return default
    try:
        value = int(raw)
    except ValueError:
        raise ValidationError({name: tr("Must be an integer.")})
    if not (minimum <= value <= maximum):
        raise ValidationError({name: tr("Must be between {0} and {1}.", minimum, maximum)})
    return value


def scope_to_profile(qs, request, field='family_member'):
    """
    Which person's records a patient list shows (PRD FAM-5):
      no ?family_member_id      -> the account holder's own records only
      ?family_member_id=<uuid>  -> that family profile (the queryset is already limited to the patient)
      ?family_member_id=all     -> everyone on the account
    """
    raw = request.query_params.get('family_member_id')
    if raw == 'all':
        return qs
    member_id = uuid_param(request, 'family_member_id')
    if member_id:
        return qs.filter(**{f"{field}_id": member_id})
    return qs.filter(**{f"{field}__isnull": True})
