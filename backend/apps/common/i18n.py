"""
Server text in the user's language (T10.26 part 3). Same model as the web app (frontend/src/i18n):
the English text is the key, the Bangla text comes from apps/common/locale/bn.json, and anything
without an entry stays English.

    tr("Queue entry not found.")
    tr("Token {0} is already called in.", token)     # {0} placeholders, so Bangla keeps its word order
    LABELS = {'X': msg("Low blood glucose")}         # module-level text: mark it, translate where shown

Which language:
  * API responses: the request's. LocaleMiddleware reads the Accept-Language header, which the web app
    sets to the language the person chose; with no header the text is English.
  * Text written for someone else (in-app notifications): `with in_language_of(user): ...` uses the
    recipient's saved preferred_language, whoever's request caused it.

Django's own messages (admin, some password rules) come from Django's Bangla catalogue. DRF's built-in
messages ("This field is required.") have none; apps/common/exceptions.py translates them from this
catalogue in error responses.

`tests/test_i18n_catalog.py` checks that every tr()/msg() text has a Bangla entry with the same
placeholders, and that the catalogue has no unused entries.
"""
import json
import re
from functools import lru_cache
from pathlib import Path

from django.utils import translation

CATALOG_PATH = Path(__file__).resolve().parent / 'locale' / 'bn.json'
_PLACEHOLDER = re.compile(r'\{(\d+)\}')


@lru_cache(maxsize=1)
def bangla_catalog() -> dict:
    return json.loads(CATALOG_PATH.read_text(encoding='utf-8'))


def current_language() -> str:
    """'bn' or 'en' for the active request / override."""
    lang = (translation.get_language() or '').lower()
    return 'bn' if lang.startswith('bn') else 'en'


def tr(text: str, *args) -> str:
    out = bangla_catalog().get(text, text) if current_language() == 'bn' else text
    if not args:
        return out
    return _PLACEHOLDER.sub(lambda m: '' if args[int(m.group(1))] is None else str(args[int(m.group(1))]), out)


def msg(text: str) -> str:
    """Marks text defined at module level for the catalogue check; show it with tr(value)."""
    return text


def in_language_of(user):
    """Context manager: translate in `user`'s saved language (English if unknown)."""
    lang = getattr(user, 'preferred_language', None)
    return translation.override('bn' if lang == 'bn' else 'en')

