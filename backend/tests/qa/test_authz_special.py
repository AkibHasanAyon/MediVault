"""
Targeted authorization scenarios: QR token reuse/rebinding, scope enforcement, expiry/revocation,
X-Forwarded-For audit spoofing, mass assignment, UUID enumeration, OTP brute force/enumeration,
throttle bypass, and server errors on non-owner creates.

Each test records observations into results_special.json and asserts the PRD-expected behaviour,
so a FAILED test == confirmed deviation.
"""
import uuid
from datetime import timedelta

import pytest
from django.core.cache import cache
from django.utils import timezone
from rest_framework.test import APIClient

from tests.qa.authz_world import build_world, client_for, call, write_results

OBS = {}


@pytest.fixture(autouse=True)
def _guards(settings):
    settings.OPENAI_API_KEY = ""
    settings.GOOGLE_API_KEY = ""
    cache.clear()
    yield
    cache.clear()


@pytest.fixture(scope="module", autouse=True)
def _dump():
    yield
    write_results("special", OBS)


def rec(key, **kw):
    OBS[key] = kw
    return kw


def ids_in(body, *objs):
    return [str(o.id) for o in objs if str(o.id) in body]


# ------------------------------------------------------------------ QR / sharing
@pytest.mark.django_db
def test_qr_token_rebinding_by_second_doctor():
    from apps.sharing.models import ConsultationShare, ShareAuditLog
    w = build_world()
    d1, d2 = client_for(w, "D1"), client_for(w, "D2")
    s_before, b_before, _, _ = call(d2, "GET", "/api/v1/documents/")
    st, body, _, exc = call(d2, "POST", "/api/v1/sharing/scan/", {"token": w.p1_token})
    share = ConsultationShare.objects.get(pk=w.p1.share.pk)
    _, d2_docs, _, _ = call(d2, "GET", "/api/v1/documents/")
    _, d2_doc, _, _ = call(d2, "GET", f"/api/v1/documents/{w.p1.doc.id}/")
    s_brief, d2_brief, _, _ = call(d2, "GET", f"/api/v1/doctor/patients/{w.P1.id}/brief/")
    _, d1_docs, _, _ = call(d1, "GET", "/api/v1/documents/")
    r = rec("qr_rebinding", scan_status=st, scan_exc=exc,
            share_doctor_after="D2" if share.doctor_id == w.D2.id else ("D1" if share.doctor_id == w.D1.id else share.doctor_id),
            d2_docs_before=ids_in(b_before, w.p1.doc), d2_docs_after=ids_in(d2_docs, w.p1.doc),
            d2_retrieve_has_ocr="P1OCRTEXT" in d2_doc, d2_brief_status=s_brief, d2_brief_has_P1="P1MEDWarfex" in d2_brief,
            d1_docs_after=ids_in(d1_docs, w.p1.doc),
            audit_rows=list(ShareAuditLog.objects.filter(share=share).values_list("doctor__user__full_name", flat=True)))
    assert share.doctor_id == w.D1.id and not r["d2_docs_after"], r


@pytest.mark.django_db
@pytest.mark.parametrize("mode", ["expired", "revoked"])
@pytest.mark.parametrize("doctor", ["D1", "D2"])
def test_qr_dead_token_cannot_be_rescanned(mode, doctor):
    from apps.sharing.models import ConsultationShare
    w = build_world()
    if mode == "expired":
        w.p1.share.expires_at = timezone.now() - timedelta(seconds=1)
    else:
        w.p1.share.is_active = False
    w.p1.share.save()
    c = client_for(w, doctor)
    st, body, _, exc = call(c, "POST", "/api/v1/doctor/consultation/scan-qr/", {"token": w.p1_token})
    sh = ConsultationShare.objects.get(pk=w.p1.share.pk)
    _, docs, _, _ = call(c, "GET", "/api/v1/documents/")
    s_brief, _, _, _ = call(c, "GET", f"/api/v1/doctor/patients/{w.P1.id}/brief/")
    r = rec(f"qr_dead_{mode}_{doctor}", status=st, exc=exc, is_active=sh.is_active, expires_past=sh.expires_at < timezone.now(),
            docs_visible=ids_in(docs, w.p1.doc), brief_status=s_brief)
    assert st == 403 and not r["docs_visible"] and s_brief == 403, r


@pytest.mark.django_db
def test_qr_scope_enforcement():
    """P1 shares NOTHING (all_documents=False, no specific docs, no meds, no vitals). What does the doctor get?"""
    from apps.sharing.models import ConsultationShare
    w = build_world()
    p1 = client_for(w, "P1")
    st, body, _, _ = call(p1, "POST", "/api/v1/sharing/qr/generate/",
                          {"all_documents": False, "specific_document_ids": [], "active_medications": False,
                           "vitals_90d": False})
    assert st == 201, body
    import json
    data = json.loads(body)["data"]
    d2 = client_for(w, "D2")
    scan_st, scan_body, _, scan_exc = call(d2, "POST", "/api/v1/sharing/scan/", {"token": data["token"]})
    sh = ConsultationShare.objects.get(pk=data["share_id"])
    bound = sh.doctor_id == w.D2.id
    if not bound:  # scan endpoint failed before binding; bind as a successful scan would
        sh.doctor = w.D2; sh.save()
    _, docs, _, _ = call(d2, "GET", "/api/v1/documents/")
    _, doc1, _, _ = call(d2, "GET", f"/api/v1/documents/{w.p1.doc.id}/")
    bst, brief, _, _ = call(d2, "GET", f"/api/v1/doctor/patients/{w.P1.id}/brief/?refresh=true")
    r = rec("qr_scope_nothing_shared", scope=sh.permitted_scope, scan_status=scan_st, scan_exc=scan_exc,
            bound_by_scan=bound, documents_list_leak=ids_in(docs, w.p1.doc), retrieve_has_entities="P1ENTITY" in doc1,
            brief_status=bst, brief_has_meds="P1MEDWarfex" in brief, brief_has_doc_title="P1DOC-Lipid" in brief,
            brief_has_glucose_avg='"glucose_90_day_avg_mmol":9.9' in brief, brief_has_bp="151/97" in brief)
    leaks = [k for k in ("documents_list_leak", "retrieve_has_entities", "brief_has_meds", "brief_has_doc_title",
                         "brief_has_glucose_avg", "brief_has_bp") if r[k]]
    assert not leaks, r


@pytest.mark.django_db
def test_doctor_reads_stop_immediately_on_revoke_and_expiry():
    w = build_world()
    d1, p1 = client_for(w, "D1"), client_for(w, "P1")
    a = call(d1, "GET", f"/api/v1/documents/{w.p1.doc.id}/")[0]
    b = call(d1, "GET", f"/api/v1/doctor/patients/{w.P1.id}/brief/")[0]  # warms 10-min brief cache
    rv = call(p1, "POST", f"/api/v1/sharing/{w.p1.share.id}/revoke/")[0]
    a2 = call(d1, "GET", f"/api/v1/documents/{w.p1.doc.id}/")[0]
    b2 = call(d1, "GET", f"/api/v1/doctor/patients/{w.P1.id}/brief/")[0]
    r = rec("revoke_cutoff", before_doc=a, before_brief=b, revoke=rv, after_doc=a2, after_brief=b2)
    assert (a, b, rv) == (200, 200, 200) and a2 == 404 and b2 == 403, r


@pytest.mark.django_db
@pytest.mark.parametrize("xff", ["6.6.6.6, 10.0.0.1", "not-an-ip"])
def test_xff_spoofing_into_share_audit_log(xff):
    from apps.sharing.models import ShareAuditLog
    w = build_world()
    d1 = client_for(w, "D1")
    st, body, _, exc = call(d1, "POST", "/api/v1/sharing/scan/", {"token": w.p1_token},
                            HTTP_X_FORWARDED_FOR=xff, REMOTE_ADDR="203.0.113.9")
    logs = list(ShareAuditLog.objects.filter(share=w.p1.share).values_list("ip_address", flat=True))
    r = rec(f"xff_audit[{xff}]", status=st, exc=exc, audit_ips=logs, real_remote_addr="203.0.113.9")
    assert logs == ["203.0.113.9"], r


# ------------------------------------------------------------------ mass assignment
@pytest.mark.django_db
def test_mass_assignment_document_fk_and_flags():
    from apps.documents.models import MedicalDocument
    w = build_world()
    p1 = client_for(w, "P1")
    st, body, _, _ = call(p1, "PATCH", f"/api/v1/documents/{w.p1.doc.id}/",
                          {"family_member": str(w.p2.fam.id), "user_confirmed": True, "processing_status": "FAILED",
                           "raw_ocr_text": "FORGED", "patient": str(w.P2.id)})
    d = MedicalDocument.objects.get(pk=w.p1.doc.pk)
    r = rec("mass_doc", status=st, family_member_is_P2s=d.family_member_id == w.p2.fam.id,
            P2_family_name_leaked_to_P1="P2FAMILY Kid" in body, user_confirmed=d.user_confirmed,
            processing_status=d.processing_status, raw_ocr_text=d.raw_ocr_text, patient_still_P1=d.patient_id == w.P1.id)
    assert not r["family_member_is_P2s"] and not r["P2_family_name_leaked_to_P1"], r


@pytest.mark.django_db
@pytest.mark.parametrize("actor", ["P1", "D1"])
def test_mass_assignment_prescription_reassign_patient(actor):
    from apps.prescriptions.models import Prescription
    w = build_world()
    c = client_for(w, actor)
    st, body, _, _ = call(c, "PATCH", f"/api/v1/prescriptions/{w.p1.rx.id}/",
                          {"patient": str(w.P2.id), "doctor": str(w.D2.id), "family_member": str(w.p2.fam.id),
                           "clinic": str(w.C2.id)})
    rx = Prescription.objects.get(pk=w.p1.rx.pk)
    _, p2list, _, _ = call(client_for(w, "P2"), "GET", "/api/v1/prescriptions/")
    r = rec(f"mass_rx_{actor}", status=st, patient_now="P2" if rx.patient_id == w.P2.id else "P1",
            doctor_now="D2" if rx.doctor_id == w.D2.id else "D1", family_member_is_P2s=rx.family_member_id == w.p2.fam.id,
            P2_family_name_in_response="P2FAMILY Kid" in body, P2_sees_rx=str(rx.id) in p2list)
    assert r["patient_now"] == "P1" and not r["family_member_is_P2s"], r


@pytest.mark.django_db
def test_mass_assignment_appointment_and_medication_and_logs():
    from apps.appointments.models import Appointment
    from apps.medications.models import Medication
    from apps.health_logs.models import BloodGlucoseLog
    from apps.ai_services.models import AIConversation
    w = build_world()
    p1 = client_for(w, "P1")
    s1, b1, _, _ = call(p1, "PATCH", f"/api/v1/appointments/{w.p1.appt.id}/",
                        {"patient": str(w.P2.id), "doctor": str(w.D2.id), "status": "COMPLETED"})
    ap = Appointment.objects.get(pk=w.p1.appt.pk)
    s2, b2, _, _ = call(p1, "PATCH", f"/api/v1/medications/{w.p1.med.id}/",
                        {"patient": str(w.P2.id), "provenance": "CLINICIAN_AUTHORED", "source_prescription": str(w.p2.rx.id)})
    md = Medication.objects.get(pk=w.p1.med.pk)
    s3, b3, _, _ = call(p1, "PATCH", f"/api/v1/health-logs/glucose/{w.p1.glucose.id}/",
                        {"patient": str(w.P2.id), "is_danger": True, "glucose_value_mmol": "6.0"})
    g = BloodGlucoseLog.objects.get(pk=w.p1.glucose.pk)
    s4, _, _, _ = call(p1, "PATCH", f"/api/v1/ai/conversations/{w.p1.conv.id}/", {"patient": str(w.P2.id)})
    cv = AIConversation.objects.get(pk=w.p1.conv.pk)
    s5, b5, _, _ = call(p1, "POST", "/api/v1/health-logs/glucose/", {"glucose_value_mmol": "6.0", "family_member": str(w.p2.fam.id)})
    r = rec("mass_misc", appt_status=s1, appt_patient_now="P2" if ap.patient_id == w.P2.id else "P1",
            appt_doctor_now="D2" if ap.doctor_id == w.D2.id else "DU", appt_state=ap.status,
            med_status=s2, med_patient_still_P1=md.patient_id == w.P1.id, med_provenance=md.provenance,
            med_source_rx_is_P2s=md.source_prescription_id == w.p2.rx.id,
            glucose_status=s3, glucose_patient_still_P1=g.patient_id == w.P1.id, glucose_is_danger=g.is_danger,
            conv_status=s4, conv_patient_still_P1=cv.patient_id == w.P1.id, glucose_create_with_P2_family=s5)
    assert r["appt_patient_now"] == "P1" and r["appt_doctor_now"] == "DU" and not r["med_source_rx_is_P2s"], r


@pytest.mark.django_db
def test_mass_assignment_auth_profile_and_registration():
    from apps.accounts.models import User
    w = build_world()
    p1 = client_for(w, "P1")
    s_patch = call(p1, "PATCH", "/api/v1/auth/me/", {"role": "ADMIN", "is_staff": True})[0]
    s_put = call(p1, "PUT", "/api/v1/auth/profile/", {"role": "ADMIN", "is_staff": True})[0]
    anon = APIClient()
    s_reg, b_reg, _, _ = call(anon, "POST", "/api/v1/auth/register/",
                              {"email": "qa.mass1@example.test", "full_name": "Mass One", "role": "PATIENT",
                               "phone_number": "01799000001", "accept_terms": True,
                               "is_staff": True, "is_superuser": True, "is_active": True, "is_phone_verified": True,
                               "is_email_verified": True})
    u1 = User.objects.filter(email="qa.mass1@example.test").first()
    s_admin, b_admin, _, _ = call(anon, "POST", "/api/v1/auth/register/",
                                  {"email": "qa.mass2@example.test", "full_name": "Mass Two", "role": "ADMIN",
                                   "phone_number": "01799000002", "accept_terms": True})
    s_doc, _, _, _ = call(anon, "POST", "/api/v1/auth/register/",
                          {"email": "qa.mass3@example.test", "full_name": "Mass Three", "role": "DOCTOR",
                           "phone_number": "01799000003", "accept_terms": True,
                           "is_verified_practitioner": True, "is_verified": True, "bmdc_number": "A-1"})
    u3 = User.objects.filter(email="qa.mass3@example.test").first()
    s_as, _, _, _ = call(anon, "POST", "/api/v1/auth/register/",
                         {"email": "qa.mass4@example.test", "full_name": "Mass Four", "role": "ASSISTANT",
                          "phone_number": "01799000004", "accept_terms": True,
                          "clinic_id": str(w.C1.id), "is_active": True})
    u4 = User.objects.filter(email="qa.mass4@example.test").first()
    ac = APIClient()
    from rest_framework_simplejwt.tokens import RefreshToken
    if u4:
        ac.credentials(HTTP_AUTHORIZATION=f"Bearer {RefreshToken.for_user(u4).access_token}")
    s_as_today = call(ac, "GET", "/api/v1/assistant/queue/today/")[0]
    r = rec("mass_auth", me_patch=s_patch, profile_put=s_put, p1_role_after=User.objects.get(pk=w.u_P1.pk).role,
            reg_status=s_reg, reg_is_staff=getattr(u1, "is_staff", None), reg_is_superuser=getattr(u1, "is_superuser", None),
            reg_phone_verified=getattr(u1, "is_phone_verified", None), reg_email_verified=getattr(u1, "is_email_verified", None),
            admin_reg_status=s_admin, admin_created=User.objects.filter(email="qa.mass2@example.test").exists(),
            doctor_reg_status=s_doc, doctor_verified=getattr(getattr(u3, "doctor_profile", None), "is_verified_practitioner", None),
            assistant_reg_status=s_as, assistant_profile_active=getattr(getattr(u4, "assistant_profile", None), "is_active", None),
            assistant_today_status=s_as_today)
    assert (r["me_patch"] in (403, 405) and r["reg_is_staff"] is False and not r["admin_created"]
            and r["doctor_verified"] is False and r["assistant_today_status"] == 403
            and not r["reg_phone_verified"]), r


# ------------------------------------------------------------------ UUID enumeration
@pytest.mark.django_db
@pytest.mark.parametrize("actor", ["P2", "D2", "A1", "A2"])
def test_uuid_existence_oracle(actor):
    w = build_world()
    c = client_for(w, actor)
    rnd = str(uuid.uuid4())
    probes = {
        "GET documents/{id}": ("GET", "/api/v1/documents/{}/", w.p1.doc.id, None),
        "GET glucose/{id}": ("GET", "/api/v1/health-logs/glucose/{}/", w.p1.glucose.id, None),
        "GET medications/{id}": ("GET", "/api/v1/medications/{}/", w.p1.med.id, None),
        "GET prescriptions/{id}": ("GET", "/api/v1/prescriptions/{}/", w.p1.rx.id, None),
        "GET reports/{id}": ("GET", "/api/v1/reports/{}/", w.p1.report.id, None),
        "GET appointments/{id}": ("GET", "/api/v1/appointments/{}/", w.p1.appt.id, None),
        "GET ai/conversations/{id}": ("GET", "/api/v1/ai/conversations/{}/", w.p1.conv.id, None),
        "GET sharing/sessions/{id}": ("GET", "/api/v1/sharing/sessions/{}/", w.p1.share.id, None),
        "POST sharing/{id}/revoke": ("POST", "/api/v1/sharing/{}/revoke/", w.p1.share.id, None),
        "GET doctor/patients/{id}/brief": ("GET", "/api/v1/doctor/patients/{}/brief/", w.P1.id, None),
        "POST doctor/queue/{id}/call-in (other doctor's entry)": ("POST", "/api/v1/doctor/queue/{}/call-in/", w.qe_p1_c1.id if actor != "D1" else w.qe_p1_c2.id, None),
        "PATCH assistant/queue/{id}/status (other clinic's entry, bad state)": ("PATCH", "/api/v1/assistant/queue/{}/status/", w.qe_p1_c1.id if actor == "A2" else w.qe_p1_c2.id, {"state": "BOGUS"}),
        "POST medications/reminders/{id}/action (bad action)": ("POST", "/api/v1/medications/reminders/{}/action/", w.p1.reminder.id, {"action": "BOGUS"}),
    }
    out = {}
    for k, (m, tpl, real, data) in probes.items():
        sr, br, _, er = call(c, m, tpl.format(real), data)
        sf, bf, _, ef = call(c, m, tpl.format(rnd), data)
        out[k] = dict(real=sr, fake=sf, oracle=(sr != sf), real_body=br[:120], fake_body=bf[:120], exc=er or ef)
    rec(f"uuid_oracle_{actor}", **out)
    oracles = {k: (v["real"], v["fake"]) for k, v in out.items() if v["oracle"]}
    assert not oracles, oracles


# ------------------------------------------------------------------ OTP
def _capture_otp(monkeypatch):
    from apps.accounts.services.otp_service import OTPService
    box = {}
    orig = OTPService.generate_otp.__func__

    def gen(cls, identifier, secondary_identifier=None, **kwargs):
        code = orig(cls, identifier, secondary_identifier, **kwargs)
        box["code"] = code
        return code
    monkeypatch.setattr(OTPService, "generate_otp", classmethod(gen))
    # These probes deliberately issue several codes back to back; the resend cooldown is
    # covered by its own test.
    monkeypatch.setattr(OTPService, "RESEND_COOLDOWN_SECONDS", 0)
    return box


_ip = [0]


def _xff():
    _ip[0] += 1
    return f"198.51.{_ip[0] // 250}.{_ip[0] % 250 + 1}"


@pytest.mark.django_db
def test_otp_request_reveals_account_existence_and_pii():
    w = build_world()
    anon = APIClient()
    s_known, b_known, _, _ = call(anon, "POST", "/api/v1/auth/otp/request/", {"email": "qa.p1@example.test"}, HTTP_X_FORWARDED_FOR=_xff())
    s_unk, b_unk, _, _ = call(anon, "POST", "/api/v1/auth/otp/request/", {"email": "nobody@example.test"}, HTTP_X_FORWARDED_FOR=_xff())
    s_kp, b_kp, _, _ = call(anon, "POST", "/api/v1/auth/otp/request/", {"phone_number": "01711000002"}, HTTP_X_FORWARDED_FOR=_xff())
    s_up, b_up, _, _ = call(anon, "POST", "/api/v1/auth/otp/request/", {"phone_number": "01711999999"}, HTTP_X_FORWARDED_FOR=_xff())
    s_rs, b_rs, _, _ = call(anon, "POST", "/api/v1/auth/resend-otp/", {"email": "nobody@example.test"}, HTTP_X_FORWARDED_FOR=_xff())
    s_again, _, _, _ = call(anon, "POST", "/api/v1/auth/otp/request/", {"email": "qa.p1@example.test"}, HTTP_X_FORWARDED_FOR=_xff())
    s_resend, _, _, _ = call(anon, "POST", "/api/v1/auth/resend-otp/", {"email": "qa.p1@example.test"}, HTTP_X_FORWARDED_FOR=_xff())
    r = rec("otp_enumeration", known_email=s_known, known_email_body=b_known[:260], unknown_email=s_unk,
            unknown_email_body=b_unk[:160], known_phone=s_kp, known_phone_body=b_kp[:260], unknown_phone=s_up,
            resend_unknown=s_rs, phone_of_email_account_disclosed="+8801711000001" in b_known,
            email_of_phone_account_disclosed="qa.p2@example.test" in b_kp,
            immediate_second_request=s_again, immediate_resend=s_resend)
    assert s_known == s_unk and not r["phone_of_email_account_disclosed"], r


def _wrong(code):
    return f"{(int(code) + 1) % 1000000:06d}"


def _attempt_sequence(monkeypatch, k_wrong, path, ident):
    """Issue a fresh OTP for P1, submit k wrong codes on `path` with `ident`, then the right one."""
    box = _capture_otp(monkeypatch)
    anon = APIClient()
    st, b, _, _ = call(anon, "POST", "/api/v1/auth/otp/request/", {"email": "qa.p1@example.test"}, HTTP_X_FORWARDED_FOR=_xff())
    assert st == 200, b
    code = box["code"]
    msgs = []
    for _ in range(k_wrong):
        s, body, _, _ = call(anon, "POST", path, dict(ident, otp_code=_wrong(code)), HTTP_X_FORWARDED_FOR=_xff())
        msgs.append(body[:90])
    s, body, _, _ = call(anon, "POST", path, dict(ident, otp_code=code), HTTP_X_FORWARDED_FOR=_xff())
    return s, msgs, body


@pytest.mark.django_db
@pytest.mark.parametrize("path,ident,label", [
    ("/api/v1/auth/otp/verify/", {"email": "qa.p1@example.test"}, "otp/verify by email"),
    ("/api/v1/auth/verify-phone/", {"phone_number": "+8801711000001"}, "verify-phone by phone"),
])
def test_otp_bruteforce_budget(monkeypatch, path, ident, label):
    """Largest k such that the correct OTP is still accepted after k wrong guesses on one issued code."""
    build_world()
    accepted_after = []
    last_msgs = None
    for k in range(0, 16):
        cache.clear()
        s, msgs, body = _attempt_sequence(monkeypatch, k, path, ident)
        if s == 200:
            accepted_after.append(k)
            last_msgs = msgs
    budget = max(accepted_after) if accepted_after else -1
    rec(f"otp_bruteforce[{label}]", accepted_after_k_wrong=accepted_after, max_wrong_before_success=budget,
        guesses_per_issued_code=budget + 1, messages_seen=last_msgs, MAX_ATTEMPTS_constant=3)
    assert budget <= 2, f"{label}: correct OTP still accepted after {budget} wrong guesses (MAX_ATTEMPTS=3)"


@pytest.mark.django_db
def test_otp_mixed_identifier_budget(monkeypatch):
    """Alternate email/phone identifiers and both endpoints against one issued code."""
    build_world()
    box = _capture_otp(monkeypatch)
    anon = APIClient()
    call(anon, "POST", "/api/v1/auth/otp/request/", {"email": "qa.p1@example.test"}, HTTP_X_FORWARDED_FOR=_xff())
    code = box["code"]
    combos = [("/api/v1/auth/otp/verify/", {"email": "qa.p1@example.test"}),
              ("/api/v1/auth/verify-phone/", {"phone_number": "01711000001"}),
              ("/api/v1/auth/otp/verify/", {"phone_number": "+8801711000001"}),
              ("/api/v1/auth/verify-phone/", {"email": "QA.P1@example.test"})]
    evaluated = 0
    log = []
    for i in range(40):
        p, ident = combos[i % 4]
        s, body, _, _ = call(anon, "POST", p, dict(ident, otp_code=_wrong(code)), HTTP_X_FORWARDED_FOR=_xff())
        if "Invalid OTP code" in body:
            evaluated += 1
        log.append((i, p.split("/")[-2], list(ident)[0], body[30:100]))
    s_ok, b_ok, _, _ = call(anon, "POST", combos[0][0], dict(combos[0][1], otp_code=code), HTTP_X_FORWARDED_FOR=_xff())
    rec("otp_mixed", wrong_guesses_evaluated=evaluated, correct_after_40_wrong=s_ok, sample=log[:16])
    assert evaluated <= 3, evaluated


@pytest.mark.django_db
def test_anon_throttle_bypass_via_xff():
    build_world()
    anon = APIClient()
    fixed = [call(anon, "POST", "/api/v1/auth/otp/request/", {"email": "nobody@example.test"},
                  HTTP_X_FORWARDED_FOR="192.0.2.50")[0] for _ in range(35)]
    cache.clear()
    rotating = [call(anon, "POST", "/api/v1/auth/otp/request/", {"email": "nobody@example.test"},
                     HTTP_X_FORWARDED_FOR=_xff())[0] for _ in range(35)]
    cache.clear()
    no_xff = [call(anon, "POST", "/api/v1/auth/otp/request/", {"email": "nobody@example.test"})[0] for _ in range(35)]
    r = rec("throttle_xff", fixed_xff_first429=(fixed.index(429) + 1) if 429 in fixed else None,
            rotating_xff_429s=rotating.count(429), no_xff_first429=(no_xff.index(429) + 1) if 429 in no_xff else None)
    assert r["rotating_xff_429s"] > 0, r


# ------------------------------------------------------------------ 500s on unusual-but-valid actor calls
NONPAT_REQS = {
    "POST health-logs/glucose": ("/api/v1/health-logs/glucose/", lambda w, t: {"glucose_value_mmol": "6.0"}),
    "POST health-logs/blood-pressure": ("/api/v1/health-logs/blood-pressure/", lambda w, t: {"systolic_mmHg": 120, "diastolic_mmHg": 80}),
    "POST health-logs/weight": ("/api/v1/health-logs/weight/", lambda w, t: {"weight_kg": "70.0"}),
    "POST health-logs/symptoms": ("/api/v1/health-logs/symptoms/", lambda w, t: {"symptom_tags": "x"}),
    "POST medications": ("/api/v1/medications/", lambda w, t: {"name": "X", "strength": "1mg", "dosage_pattern": "1+0+0", "start_date": t}),
    "POST ai/conversations": ("/api/v1/ai/conversations/", lambda w, t: {"title": "x"}),
}


@pytest.mark.django_db
@pytest.mark.parametrize("req", list(NONPAT_REQS))
@pytest.mark.parametrize("actor", ["D1", "A1", "STAFF"])
def test_non_patient_creates_do_not_500(actor, req):
    w = build_world()
    c = client_for(w, actor)
    u, d = NONPAT_REQS[req]
    s, b, _, e = call(c, "POST", u, d(w, str(timezone.localdate())))
    rec(f"non_patient_create[{actor}] {req}", status=s, exc=(e or "")[:200], body=b[:100])
    assert s < 500, e


@pytest.mark.django_db
def test_misc_500_probes():
    w = build_world()
    p1, staff, a1 = client_for(w, "P1"), client_for(w, "STAFF"), client_for(w, "A1")
    out = {}
    s, b, _, e = call(p1, "GET", "/api/v1/medications/adherence-stats/?days=abc"); out["adherence-stats?days=abc (P1)"] = (s, (e or "")[:200])
    s, b, _, e = call(staff, "POST", "/api/v1/assistant/queue/assign-token/",
                      {"patient_phone": "01799000009", "doctor_id": str(uuid.uuid4())}); out["assign-token staff, no clinic, unknown doctor"] = (s, (e or "")[:200])
    s, b, _, e = call(a1, "POST", "/api/v1/assistant/queue/assign-token/",
                      {"patient_phone": "01711000011", "patient_name": "x", "doctor_id": str(w.D1.id)})
    from apps.patients.models import PatientProfile
    out["assign-token with a DOCTOR's phone (A1)"] = (s, (e or "")[:200],
                                                      "doctor user got PatientProfile" if PatientProfile.objects.filter(user=w.u_D1).exists() else "no profile")
    rec("misc_500", **{k: list(v) for k, v in out.items()})
    assert all(v[0] < 500 for v in out.values()), out
