import os, re, sys
from datetime import timedelta
from unittest import mock
import pytest
from django.core import mail
from django.utils import timezone

from tests.qa.qa_common import *  # noqa

pytestmark = pytest.mark.django_db

REG = "/api/v1/auth/register/"
VERIFY = "/api/v1/auth/verify-phone/"


def _code_from_outbox():
    m = re.search(r"(\d{6})", mail.outbox[-1].subject)
    return m.group(1)


def _register(client, email="qa1@example.com", phone="+8801711111111", password="Str0ng!Passw0rd#", **extra):
    payload = {"phone_number": phone, "email": email, "full_name": "Rahim QA", "password": password, "role": "PATIENT",
               "accept_terms": True}
    payload.update(extra)
    return client.post(REG, payload, format="json")


def test_register_otp_verify_issues_jwt(client):
    r = _register(client)
    assert r.status_code == 201, r.content
    assert len(mail.outbox) == 1
    code = _code_from_outbox()
    r2 = client.post(VERIFY, {"email": "qa1@example.com", "otp_code": code}, format="json")
    assert r2.status_code == 200, r2.content
    assert r2.data["access"] and r2.data["refresh"]
    assert r2.data["user"]["is_phone_verified"] is True


def test_login_refresh_rotation_and_logout(client):
    _register(client)
    r = client.post("/api/v1/auth/login/", {"phone_number": "+8801711111111", "password": "Str0ng!Passw0rd#"}, format="json")
    assert r.status_code == 200, r.content
    old_refresh = r.data["refresh"]
    r2 = client.post("/api/v1/auth/refresh/", {"refresh": old_refresh}, format="json")
    assert r2.status_code == 200 and "refresh" in r2.data
    new_refresh = r2.data["refresh"]
    r3 = client.post("/api/v1/auth/refresh/", {"refresh": old_refresh}, format="json")
    assert r3.status_code == 401, f"old refresh reused after rotation: {r3.status_code}"
    r4 = client.post("/api/v1/auth/logout/", {"refresh": new_refresh}, format="json")
    assert r4.status_code == 200
    r5 = client.post("/api/v1/auth/refresh/", {"refresh": new_refresh}, format="json")
    assert r5.status_code == 401, f"refresh usable after logout: {r5.status_code}"


@pytest.mark.parametrize("offset,ok", [(299, True), (301, False)])
def test_otp_expiry_boundary(client, offset, ok):
    _register(client)
    code = _code_from_outbox()
    real_now = timezone.now
    fake = real_now() + timedelta(seconds=offset)
    with mock.patch("django.utils.timezone.now", return_value=fake):
        r = client.post(VERIFY, {"email": "qa1@example.com", "otp_code": code}, format="json")
    assert (r.status_code == 200) == ok, (offset, r.status_code, r.data)


def test_otp_three_wrong_attempts_then_correct_code_must_fail(client):
    """AUTH-3: rate-limit after 3 failed attempts."""
    _register(client)
    code = _code_from_outbox()
    wrong = "000000" if code != "000000" else "111111"
    msgs = []
    for _ in range(3):
        r = client.post(VERIFY, {"email": "qa1@example.com", "otp_code": wrong}, format="json")
        msgs.append((r.status_code, r.data.get("message")))
    r = client.post(VERIFY, {"email": "qa1@example.com", "otp_code": code}, format="json")
    assert r.status_code == 400, f"after 3 failures {msgs}, correct code -> {r.status_code} {r.data.get('message')}"


def test_otp_attempts_total_across_identifiers(client):
    """Count how many wrong guesses are allowed in total for one issued OTP (email + phone + cache paths)."""
    _register(client)
    code = _code_from_outbox()
    wrong = "000000" if code != "000000" else "111111"
    accepted_guesses = 0
    for ident in [{"email": "qa1@example.com"}] * 4 + [{"phone_number": "+8801711111111"}] * 4:
        r = client.post(VERIFY, {**ident, "otp_code": wrong}, format="json")
        if "attempt(s) remaining" in (r.data.get("message") or ""):
            accepted_guesses += 1
    assert accepted_guesses <= 2, f"wrong guesses evaluated with 'remaining' message: {accepted_guesses}"


def test_resend_invalidates_old_code_and_cooldown(client):
    _register(client)
    old = _code_from_outbox()
    # Let the 60s resend cooldown elapse.
    from apps.accounts.models import OTPToken
    OTPToken.objects.update(created_at=timezone.now() - timedelta(seconds=61))
    r = client.post("/api/v1/auth/resend-otp/", {"email": "qa1@example.com"}, format="json")
    assert r.status_code == 200
    new = _code_from_outbox()
    if old != new:
        r_old = client.post(VERIFY, {"email": "qa1@example.com", "otp_code": old}, format="json")
        assert r_old.status_code == 400
    r_new = client.post(VERIFY, {"email": "qa1@example.com", "otp_code": new}, format="json")
    assert r_new.status_code == 200


def test_resend_60s_cooldown_enforced_server_side(client):
    _register(client)
    r1 = client.post("/api/v1/auth/resend-otp/", {"email": "qa1@example.com"}, format="json")
    r2 = client.post("/api/v1/auth/resend-otp/", {"email": "qa1@example.com"}, format="json")
    assert r2.status_code == 429, f"second resend within 60s -> {r2.status_code}; emails sent={len(mail.outbox)}"


def test_phone_sign_in_with_local_format_code_goes_by_email(client):
    """AUTH-2 + email-only codes: registration needs an email; signing in with the phone number
    in local format works, and the code is emailed to the account."""
    from apps.accounts.services.otp_service import OTPService
    captured = {}
    orig = OTPService.generate_otp.__func__

    def spy(cls, identifier, secondary_identifier=None, **kwargs):
        c = orig(cls, identifier, secondary_identifier, **kwargs)
        captured["code"] = c
        return c
    r = client.post(REG, {"phone_number": "01722222222", "full_name": "Phone Only", "password": "Str0ng!Passw0rd#", "accept_terms": True}, format="json")
    assert r.status_code == 400 and "email" in r.data["errors"]
    with mock.patch.object(OTPService, "generate_otp", classmethod(spy)):
        r = client.post(REG, {"phone_number": "01722222222", "email": "po@example.com", "full_name": "Phone Only",
                              "password": "Str0ng!Passw0rd#", "accept_terms": True}, format="json")
    assert r.status_code == 201, r.content
    assert mail.outbox and mail.outbox[-1].to == ["po@example.com"]
    r2 = client.post(VERIFY, {"phone_number": "01722222222", "otp_code": captured["code"]}, format="json")
    assert r2.status_code == 200, f"local-format verify -> {r2.status_code} {r2.data}"


def test_doctor_verify_returns_bmdc(client):
    r = client.post(REG, {"phone_number": "+8801733333333", "email": "doc@example.com", "full_name": "Dr QA",
                          "password": "Str0ng!Passw0rd#", "role": "DOCTOR", "bmdc_number": "A-77777", "accept_terms": True}, format="json")
    assert r.status_code == 201
    code = _code_from_outbox()
    r2 = client.post(VERIFY, {"email": "doc@example.com", "otp_code": code}, format="json")
    assert r2.status_code == 200
    assert r2.data["user"].get("bmdc_number") == "A-77777", f"bmdc_number in verify response = {r2.data['user'].get('bmdc_number')!r}"


def test_admin_role_not_self_registrable(client):
    r = _register(client, role="ADMIN")
    assert r.status_code == 400
