"""
API exception handler (T10.26 part 3): DRF's own error messages in the person's language.

MediVault's messages are translated where they are written (tr()). DRF and SimpleJWT have no Bangla
catalogue, so their built-in messages ("This field is required.", "Authentication credentials were not
provided.") are matched against apps/common/locale/bn.json here: exact text first, then the few
built-in messages that carry a value (DRF_PATTERNS). English responses are left exactly as DRF made them.
"""
import math
import re

from rest_framework.exceptions import ErrorDetail, Throttled
from rest_framework.views import exception_handler as drf_exception_handler

from .i18n import bangla_catalog, current_language, msg, tr

# Built-in DRF / SimpleJWT / Django messages the screens can show, matched exactly.
DRF_MESSAGES = [
    msg('This field is required.'),
    msg('This field may not be blank.'),
    msg('This field may not be null.'),
    msg('This list may not be empty.'),
    msg('Enter a valid email address.'),
    msg('Enter a valid phone number.'),
    msg('A valid integer is required.'),
    msg('A valid number is required.'),
    msg('Must be a valid boolean.'),
    msg('Must be a valid UUID.'),
    msg('Not a valid string.'),
    msg('Date has wrong format. Use one of these formats instead: YYYY-MM-DD.'),
    msg('Time has wrong format. Use one of these formats instead: hh:mm[:ss[.uuuuuu]].'),
    msg('Datetime has wrong format. Use one of these formats instead: YYYY-MM-DDThh:mm[:ss[.uuuuuu]][+HH:MM|-HH:MM|Z].'),
    msg('The submitted data was not a file. Check the encoding type on the form.'),
    msg('No file was submitted.'),
    msg('The submitted file is empty.'),
    msg('Authentication credentials were not provided.'),
    msg('Incorrect authentication credentials.'),
    msg('You do not have permission to perform this action.'),
    msg('Not found.'),
    msg('Malformed request.'),
    msg('A server error occurred.'),
    msg('Given token not valid for any token type'),
    msg('Token is invalid or expired'),
    msg('Token is blacklisted'),
    msg('User not found'),
    msg('User is inactive'),
    msg('No active account found with the given credentials'),
    msg('This password is too common.'),
    msg('This password is entirely numeric.'),
    msg('The password is too similar to the full name.'),
    msg('The password is too similar to the phone number.'),
    msg('The password is too similar to the email address.'),
]

# Built-in DRF / Django messages with a value in them; {0} matches the value.
DRF_PATTERNS = [
    msg('Ensure this field has no more than {0} characters.'),
    msg('Ensure this field has at least {0} characters.'),
    msg('Ensure this value is less than or equal to {0}.'),
    msg('Ensure this value is greater than or equal to {0}.'),
    msg('Ensure that there are no more than {0} digits in total.'),
    msg('Ensure that there are no more than {0} decimal places.'),
    msg('"{0}" is not a valid choice.'),
    msg('Method "{0}" not allowed.'),
    msg('Invalid pk "{0}" - object does not exist.'),
    msg('No {0} matches the given query.'),
    msg('Ensure this field has no more than {0} elements.'),
    msg('This password is too short. It must contain at least {0} characters.'),
]


def _compile(pattern):
    parts = re.split(r'(\{\d+\})', pattern)
    rx = ''.join(f'(?P<p{p[1:-1]}>.+?)' if re.fullmatch(r'\{\d+\}', p) else re.escape(p) for p in parts)
    return re.compile(f'^{rx}$', re.S)


_COMPILED = [(p, _compile(p)) for p in DRF_PATTERNS]


def _bangla(text: str):
    catalog = bangla_catalog()
    if text in catalog:
        return catalog[text]
    for pattern, rx in _COMPILED:
        m = rx.match(text)
        if m:
            values = [m.group(f'p{i}') for i in range(len(m.groupdict()))]
            return tr(pattern, *values)
    return None


def translate_known(value):
    """Bangla for every known message in a (nested) error body; anything else is left as it is."""
    if isinstance(value, str):
        out = _bangla(str(value))
        if out is None:
            return value
        return ErrorDetail(out, code=value.code) if isinstance(value, ErrorDetail) else out
    if isinstance(value, list):
        return [translate_known(v) for v in value]
    if isinstance(value, dict):
        return {k: translate_known(v) for k, v in value.items()}
    return value


def exception_handler(exc, context):
    response = drf_exception_handler(exc, context)
    if response is None or current_language() != 'bn':
        return response
    if isinstance(exc, Throttled):
        wait = math.ceil(exc.wait) if exc.wait is not None else None
        response.data = {'detail': ErrorDetail(
            tr('Too many requests. Try again in {0} seconds.', wait) if wait else tr('Too many requests. Try again shortly.'),
            code='throttled')}
        return response
    response.data = translate_known(response.data)
    return response
