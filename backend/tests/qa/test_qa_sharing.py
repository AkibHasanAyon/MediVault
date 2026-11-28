import contextlib
import os, sys
from datetime import date, timedelta
from unittest import mock
import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from tests.qa.qa_common import *  # noqa
from apps.documents.models import MedicalDocument
from apps.doctors.models import DoctorProfile
from apps.sharing.models import ConsultationShare, ShareAuditLog
from apps.patients.models import FamilyMember
from apps.health_logs.models import BloodGlucoseLog

pytestmark = pytest.mark.django_db
GEN = "/api/v1/sharing/qr/generate/"
SCAN = "/api/v1/sharing/scan/"

BMDC_PATCH = contextlib.nullcontext()  # DoctorProfile.bmdc_number now exists; no shim needed


@pytest.fixture
def world():
    p = make_patient(name="Rahim Patient")
    d = make_doctor(name="Nadia")
    pat = p.patient_profile
    a = MedicalDocument.objects.create(patient=pat, title="DocA", document_type="LAB_REPORT", document_date=date(2025, 1, 1), file="a.pdf", processing_status="COMPLETED")
    b = MedicalDocument.objects.create(patient=pat, title="DocB-SECRET", document_type="PRESCRIPTION", document_date=date(2025, 6, 1), file="b.pdf", processing_status="COMPLETED")
    BloodGlucoseLog.objects.create(patient=pat, glucose_value_mmol=__import__("decimal").Decimal("6.0"), recorded_at=timezone.now())
    pc = auth(APIClient(), p)
    dc = auth(APIClient(), d)
    dc.defaults["HTTP_USER_AGENT"] = "QA-Chamber-Browser"
    return dict(p=p, d=d, a=a, b=b, pc=pc, dc=dc)


def _scan(dc, token):
    try:
        r = dc.post(SCAN, {"token": token}, format="json", REMOTE_ADDR="10.1.2.3")
        return r.status_code, r
    except Exception as exc:
        return f"500 {type(exc).__name__}: {exc}", None


def test_scan_happy_path_unpatched(world):
    g = world["pc"].post(GEN, {}, format="json")
    assert g.status_code == 201
    st, r = _scan(world["dc"], g.data["data"]["token"])
    logs = ShareAuditLog.objects.count()
    share = ConsultationShare.objects.get()
    assert st == 200, f"scan -> {st}; audit rows written={logs}; share.doctor bound={share.doctor_id is not None}"


def test_share_list_unpatched(world):
    g = world["pc"].post(GEN, {}, format="json")
    with BMDC_PATCH:
        _scan(world["dc"], g.data["data"]["token"])
    try:
        r = world["pc"].get("/api/v1/sharing/sessions/")
        st = r.status_code
    except Exception as exc:
        st = f"500 {type(exc).__name__}: {exc}"
    assert st == 200, f"GET /sharing/sessions/ after a doctor scanned -> {st}"


def test_scan_response_shape_and_audit(world):
    g = world["pc"].post(GEN, {}, format="json")
    with BMDC_PATCH:
        st, r = _scan(world["dc"], g.data["data"]["token"])
    assert st == 200
    data = r.data["data"]
    assert {"share_id", "expires_at", "patient", "ten_second_brief", "permitted_documents", "active_medications"} <= set(data)
    log = ShareAuditLog.objects.get()
    fields = {"ip": log.ip_address, "ua": log.user_agent, "doctor": log.doctor_id is not None,
              "doc_ids_field": [f.name for f in ShareAuditLog._meta.fields]}
    print("AUDIT", fields)
    assert log.ip_address == "10.1.2.3" and log.user_agent == "QA-Chamber-Browser"
    assert any("document" in f for f in fields["doc_ids_field"]), f"QR-7: audit row has no accessed-document IDs: fields={fields['doc_ids_field']}"


def test_specific_scope_enforced_in_scan_and_brief(world):
    g = world["pc"].post(GEN, {"all_documents": False, "specific_document_ids": [str(world["a"].id)], "vitals_90d": False}, format="json")
    with BMDC_PATCH:
        st, r = _scan(world["dc"], g.data["data"]["token"])
    data = r.data["data"]
    permitted = [d["title"] for d in data["permitted_documents"]]
    brief_docs = [d["title"] for d in data["ten_second_brief"]["recent_documents"]]
    brief_glucose = data["ten_second_brief"]["glucose_90_day_avg_mmol"]
    assert permitted == ["DocA"], permitted
    assert "DocB-SECRET" not in brief_docs and brief_glucose is None, f"QR-5 brief ignores scope: recent_documents={brief_docs}, glucose_avg with vitals_90d=False={brief_glucose}"


def test_specific_ids_without_all_documents_flag(world):
    g = world["pc"].post(GEN, {"specific_document_ids": [str(world["a"].id)]}, format="json")
    with BMDC_PATCH:
        st, r = _scan(world["dc"], g.data["data"]["token"])
    permitted = [d["title"] for d in r.data["data"]["permitted_documents"]]
    assert permitted == ["DocA"], f"specific_document_ids=[A] (all_documents omitted) -> doctor sees {permitted}"


def test_doctor_document_endpoint_respects_scope(world):
    g = world["pc"].post(GEN, {"all_documents": False, "specific_document_ids": [str(world["a"].id)]}, format="json")
    with BMDC_PATCH:
        _scan(world["dc"], g.data["data"]["token"])
    r = world["dc"].get("/api/v1/documents/")
    items = r.data["results"] if isinstance(r.data, dict) and "results" in r.data else r.data
    titles = [d["title"] for d in items]
    r2 = world["dc"].get(f"/api/v1/documents/{world['b'].id}/")
    assert "DocB-SECRET" not in titles and r2.status_code in (403, 404), f"PR2: doctor list={titles}, GET DocB -> {r2.status_code}"


def test_family_member_bounded_share(world):
    pat = world["p"].patient_profile
    fm = FamilyMember.objects.create(primary_account=pat, full_name="Child", relationship="CHILD")
    MedicalDocument.objects.create(patient=pat, family_member=fm, title="ChildDoc", document_type="LAB_REPORT", document_date=date(2025, 2, 2), file="c.pdf")
    g = world["pc"].post(GEN, {"family_member_id": str(fm.id)}, format="json")
    with BMDC_PATCH:
        st, r = _scan(world["dc"], g.data["data"]["token"])
    titles = [d["title"] for d in r.data["data"]["permitted_documents"]]
    assert titles == ["ChildDoc"], f"FAM-5: share for family member exposes {titles}; patient block={r.data['data']['patient']['name']}"


def test_revoke_then_scan_and_access(world):
    g = world["pc"].post(GEN, {}, format="json")
    sid = g.data["data"]["share_id"]
    with BMDC_PATCH:
        st1, _ = _scan(world["dc"], g.data["data"]["token"])
    r = world["pc"].delete(f"/api/v1/sharing/{sid}/revoke/")
    assert r.status_code == 200
    with BMDC_PATCH:
        st2, r2 = _scan(world["dc"], g.data["data"]["token"])
    docs = world["dc"].get("/api/v1/documents/").data
    items = docs["results"] if isinstance(docs, dict) and "results" in docs else docs
    brief = world["dc"].get(f"/api/v1/doctor/patients/{world['p'].patient_profile.id}/brief/").status_code
    assert st1 == 200 and st2 == 403 and len(items) == 0 and brief == 403, (st1, st2, len(items), brief)


@pytest.mark.parametrize("offset,ok", [(1799, True), (1801, False)])
def test_expiry_boundary(world, offset, ok):
    g = world["pc"].post(GEN, {}, format="json")
    fake = timezone.now() + timedelta(seconds=offset)
    with BMDC_PATCH, mock.patch("django.utils.timezone.now", return_value=fake):
        st, _ = _scan(world["dc"], g.data["data"]["token"])
    assert (st == 200) == ok, (offset, st)


def test_failure_states_are_distinct(world):
    """QR-4: Invalid Token / Token Expired / Revoked by Patient / Unauthorized Doctor are distinct states."""
    g1 = world["pc"].post(GEN, {}, format="json")
    g2 = world["pc"].post(GEN, {}, format="json")
    world["pc"].delete(f"/api/v1/sharing/{g2.data['data']['share_id']}/revoke/")
    msgs = {}
    with BMDC_PATCH:
        msgs["invalid"] = _scan(world["dc"], "not-a-real-token")[1].data
        msgs["revoked"] = _scan(world["dc"], g2.data["data"]["token"])[1].data
        with mock.patch("django.utils.timezone.now", return_value=timezone.now() + timedelta(seconds=4000)):
            msgs["expired"] = _scan(world["dc"], g1.data["data"]["token"])[1].data
    unverified = make_doctor(verified=False)
    msgs["unauthorized"] = auth(APIClient(), unverified).post(SCAN, {"token": "x"}, format="json").data
    distinct = len({str(v) for v in msgs.values()})
    assert distinct == 4, msgs


def test_token_single_doctor_binding(world):
    g = world["pc"].post(GEN, {}, format="json")
    d2 = make_doctor(name="Other")
    d2c = auth(APIClient(), d2)
    with BMDC_PATCH:
        st1, _ = _scan(world["dc"], g.data["data"]["token"])
        st2, _ = _scan(d2c, g.data["data"]["token"])
    share = ConsultationShare.objects.get()
    r = world["dc"].get(f"/api/v1/doctor/patients/{world['p'].patient_profile.id}/brief/")
    assert st2 != 200, f"second doctor re-used consumed QR token -> {st2}; share now bound to {share.doctor.user.full_name}; first doctor brief -> {r.status_code}"


def test_generate_specific_scope_api(world):
    try:
        r = world["pc"].post(GEN, {"all_documents": False, "specific_document_ids": [str(world["a"].id)]}, format="json")
        st = r.status_code
    except Exception as exc:
        st = f"500 {type(exc).__name__}: {exc}"
    assert st == 201, f"QR generate with specific_document_ids -> {st}"


def _gen_direct(world, scope):
    """Bypass for the generate 500: same service call with JSON-safe (string) IDs."""
    from apps.sharing.services.qr_service import QRSharingService
    full = {"all_documents": True, "vitals_90d": True, "active_medications": True, "specific_document_ids": []}
    full.update(scope)
    return QRSharingService.generate_qr_share(world["p"].patient_profile, full)


def test_specific_scope_enforced_in_scan_and_brief_direct(world):
    g = _gen_direct(world, {"all_documents": False, "specific_document_ids": [str(world["a"].id)], "vitals_90d": False})
    with BMDC_PATCH:
        st, r = _scan(world["dc"], g["token"])
    data = r.data["data"]
    permitted = [d["title"] for d in data["permitted_documents"]]
    brief_docs = [d["title"] for d in data["ten_second_brief"]["recent_documents"]]
    brief_glucose = data["ten_second_brief"]["glucose_90_day_avg_mmol"]
    assert permitted == ["DocA"], permitted
    assert "DocB-SECRET" not in brief_docs and brief_glucose is None, f"QR-5 brief ignores scope: recent_documents={brief_docs}, glucose_avg with vitals_90d=False={brief_glucose}"


def test_specific_ids_without_all_documents_flag_direct(world):
    g = _gen_direct(world, {"specific_document_ids": [str(world["a"].id)]})
    with BMDC_PATCH:
        st, r = _scan(world["dc"], g["token"])
    permitted = [d["title"] for d in r.data["data"]["permitted_documents"]]
    assert permitted == ["DocA"], f"specific_document_ids=[A] with all_documents defaulted True -> doctor sees {permitted}"


def test_doctor_document_endpoint_respects_scope_direct(world):
    g = _gen_direct(world, {"all_documents": False, "specific_document_ids": [str(world["a"].id)]})
    with BMDC_PATCH:
        _scan(world["dc"], g["token"])
    r = world["dc"].get("/api/v1/documents/")
    items = r.data["results"] if isinstance(r.data, dict) and "results" in r.data else r.data
    titles = [d["title"] for d in items]
    r2 = world["dc"].get(f"/api/v1/documents/{world['b'].id}/")
    assert "DocB-SECRET" not in titles and r2.status_code in (403, 404), f"PR2: doctor list={titles}, GET DocB -> {r2.status_code}"


def test_family_member_bounded_share_direct(world):
    pat = world["p"].patient_profile
    fm = FamilyMember.objects.create(primary_account=pat, full_name="Child", relationship="CHILD")
    MedicalDocument.objects.create(patient=pat, family_member=fm, title="ChildDoc", document_type="LAB_REPORT", document_date=date(2025, 2, 2), file="c.pdf")
    g = _gen_direct(world, {"family_member_id": str(fm.id)})
    with BMDC_PATCH:
        st, r = _scan(world["dc"], g["token"])
    titles = sorted(d["title"] for d in r.data["data"]["permitted_documents"])
    assert titles == ["ChildDoc"], f"FAM-5: share for family member exposes {titles}; patient block name={r.data['data']['patient']['name']}"
