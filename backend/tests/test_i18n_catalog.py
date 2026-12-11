"""
Server text in Bangla (T10.26 part 3).

The catalogue check works like the web app's `npm run i18n:check --strict`: every text passed to tr() or
msg() in apps/ has a Bangla entry with the same placeholders, and every entry is still used. A new
English message without Bangla fails here.
"""
import ast
import re
from pathlib import Path

import pytest
from django.utils import translation

from apps.common.i18n import bangla_catalog, in_language_of, tr

APPS = Path(__file__).resolve().parent.parent / 'apps'
PLACEHOLDER = re.compile(r'\{\d+\}')


def _texts_in_code():
    found = {}
    for path in APPS.rglob('*.py'):
        if 'migrations' in path.parts or 'tests' in path.parts:
            continue
        tree = ast.parse(path.read_text(encoding='utf-8'))
        for node in ast.walk(tree):
            if (isinstance(node, ast.Call) and getattr(node.func, 'id', None) in ('tr', 'msg') and node.args
                    and isinstance(node.args[0], ast.Constant) and isinstance(node.args[0].value, str)):
                found.setdefault(node.args[0].value, f"{path.relative_to(APPS)}:{node.lineno}")
    return found


def test_every_server_text_has_bangla():
    catalog = bangla_catalog()
    missing = [f"{where}: {text}" for text, where in sorted(_texts_in_code().items()) if not catalog.get(text)]
    assert not missing, "No Bangla in apps/common/locale/bn.json for:\n" + "\n".join(missing)


def test_bangla_keeps_placeholders():
    # Bangla may leave a value out (e.g. a model name DRF puts in "No X matches the given query."),
    # but never invent one.
    bad = [k for k, v in bangla_catalog().items() if not set(PLACEHOLDER.findall(v)) <= set(PLACEHOLDER.findall(k))]
    assert not bad, f"Bangla uses placeholders the English text does not have: {bad}"
    loose = [k for k, v in bangla_catalog().items()
             if set(PLACEHOLDER.findall(v)) != set(PLACEHOLDER.findall(k)) and not k.startswith('No {0} matches')]
    assert not loose, f"Bangla drops placeholders: {loose}"


def test_no_unused_entries():
    used = set(_texts_in_code())
    unused = sorted(set(bangla_catalog()) - used)
    assert not unused, f"Entries no longer used by the code: {unused}"


def test_tr_follows_active_language():
    with translation.override('en'):
        assert tr("Queue entry not found.") == "Queue entry not found."
    with translation.override('bn'):
        assert tr("Queue entry not found.") == bangla_catalog()["Queue entry not found."]
        assert "A-001" in tr("Serial token {0} issued successfully.", "A-001")


def test_in_language_of_uses_saved_language():
    class U:
        preferred_language = 'bn'
    with in_language_of(U()):
        assert tr("Chamber 1") == bangla_catalog()["Chamber 1"]
    U.preferred_language = 'en'
    with translation.override('bn'), in_language_of(U()):
        assert tr("Chamber 1") == "Chamber 1"


@pytest.fixture
def restore_language():
    # LocaleMiddleware leaves the last request's language active on this thread; put English back.
    yield
    translation.activate('en-us')


@pytest.mark.django_db
def test_api_errors_follow_accept_language(restore_language):
    from django.contrib.auth import get_user_model
    from rest_framework.test import APIClient
    users = get_user_model().objects
    doctor = users.create_user(phone_number='+8801700000998', password='x-Pass-12345', full_name='Dr Rahman', role='DOCTOR')
    patient = users.create_user(phone_number='+8801700000999', password='x-Pass-12345', full_name='Ruma')
    bn = bangla_catalog()

    # MediVault's own message (tr): English with no header, Bangla when the app asks for it.
    api = APIClient()
    api.force_authenticate(doctor)
    en_resp = api.post('/api/v1/medications/', {}, format='json')
    bn_resp = api.post('/api/v1/medications/', {}, format='json', HTTP_ACCEPT_LANGUAGE='bn')
    assert en_resp.status_code == bn_resp.status_code == 403
    assert en_resp.data["error"] == "Only patients can add medications to their own list."
    assert bn_resp.data["error"] == bn["Only patients can add medications to their own list."]

    # DRF's built-in messages, through the exception handler.
    api.force_authenticate(patient)
    en_resp = api.post('/api/v1/medications/', {}, format='json', HTTP_ACCEPT_LANGUAGE='en')
    bn_resp = api.post('/api/v1/medications/', {}, format='json', HTTP_ACCEPT_LANGUAGE='bn')
    assert en_resp.status_code == bn_resp.status_code == 400
    assert "This field is required." in [str(m) for msgs in en_resp.data.values() for m in msgs]
    # Django's own Bangla catalogue may already cover a message ("এটি আবশ্যক।"); either way it is Bangla.
    bn_msgs = [str(m) for msgs in bn_resp.data.values() for m in msgs]
    assert bn_msgs and all(re.search('[ঀ-৿]', m) for m in bn_msgs), bn_msgs
    anon = APIClient()
    assert anon.get('/api/v1/notifications/').data["detail"] == "Authentication credentials were not provided."
    assert (anon.get('/api/v1/notifications/', HTTP_ACCEPT_LANGUAGE='bn').data["detail"]
            == bn["Authentication credentials were not provided."])


@pytest.mark.django_db
def test_notification_uses_recipient_language(restore_language):
    """A notice is written in the recipient's saved language, whatever language the request was in."""
    from django.contrib.auth import get_user_model
    from apps.notifications.models import Notification
    users = get_user_model().objects
    en_user = users.create_user(phone_number='+8801700000997', password='x-Pass-12345', full_name='Ana', preferred_language='en')
    bn_user = users.create_user(phone_number='+8801700000996', password='x-Pass-12345', full_name='Rina', preferred_language='bn')
    from apps.accounts.approvals import _tell
    with translation.override('bn'):
        _tell(en_user, lambda: (tr("Your doctor account is verified"), tr("They apply to new readings.")), '/x')
    with translation.override('en'):
        _tell(bn_user, lambda: (tr("Your doctor account is verified"), tr("They apply to new readings.")), '/x')
    assert Notification.objects.get(user=en_user).title == "Your doctor account is verified"
    assert Notification.objects.get(user=bn_user).title == bangla_catalog()["Your doctor account is verified"]
