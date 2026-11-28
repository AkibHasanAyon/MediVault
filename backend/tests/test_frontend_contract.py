"""
Contract tests: the exact request/response shapes the React frontend sends and reads.

Each test mirrors a call in frontend/src/api/*.ts. They exist because the frontend and backend had
drifted apart (prescription save, interaction check, doctor brief, QR revoke/scope, token refresh,
dose skip, walk-in doctor id) and every one of those failures was silent in the UI.
"""
from datetime import time, timedelta
from decimal import Decimal

import pytest
from django.utils import timezone
from rest_framework.test import APIClient
from rest_framework_simplejwt.tokens import RefreshToken

from tests.qa.qa_common import make_patient, make_doctor, make_clinic, make_assistant, auth
from apps.clinics.models import ClinicDoctorAssociation
from apps.health_logs.models import BloodGlucoseLog, DangerAlert
from apps.medications.models import Medication, MedicationReminder

pytestmark = pytest.mark.django_db


def _share_and_scan(patient_user, doctor_user, scope=None):
    """Patient creates a pass (api/sharing.ts generateQR), doctor scans it (scanQR)."""
    pc = auth(APIClient(), patient_user)
    gen = pc.post("/api/v1/sharing/qr/generate/", scope or {
        "all_documents": True, "specific_document_ids": [], "vitals_90d": True, "active_medications": True,
    }, format="json")
    assert gen.status_code == 201, gen.content
    data = gen.data["data"]
    scan = auth(APIClient(), doctor_user).post("/api/v1/sharing/scan/", {"token": data["token"]}, format="json")
    assert scan.status_code == 200, scan.content
    return pc, data, scan.data["data"]


# ---------------------------------------------------------------- auth

def test_refresh_route_and_rotation_match_client():
    """api/client.ts posts to /auth/refresh/ and stores the rotated refresh token."""
    user = make_patient()
    refresh = str(RefreshToken.for_user(user))
    r = APIClient().post("/api/v1/auth/refresh/", {"refresh": refresh}, format="json")
    assert r.status_code == 200
    assert r.data["access"] and r.data["refresh"] and r.data["refresh"] != refresh
    # The old token is blacklisted after rotation, so the client must keep the new one.
    assert APIClient().post("/api/v1/auth/refresh/", {"refresh": refresh}, format="json").status_code == 401


def test_profile_gives_doctor_clinics_and_assistant_doctors():
    clinic = make_clinic()
    doctor = make_doctor()
    ClinicDoctorAssociation.objects.create(clinic=clinic, doctor=doctor.doctor_profile, chamber_number="3",
                                           session_days="Sat", session_start_time="17:00", session_end_time="21:00")
    assistant = make_assistant(clinic)

    d = auth(APIClient(), doctor).get("/api/v1/auth/profile/").data["data"]
    assert d["is_verified_practitioner"] is True
    assert d["clinic_id"] == str(clinic.id)
    assert d["clinics"] == [{"id": str(clinic.id), "name": clinic.name, "branch": clinic.branch, "chamber_number": "3"}]

    a = auth(APIClient(), assistant).get("/api/v1/auth/profile/").data["data"]
    assert a["clinic_id"] == str(clinic.id) and a["clinic_name"] == clinic.name
    assert [row["doctor_profile_id"] for row in a["clinic_doctors"]] == [str(doctor.doctor_profile.id)]
    assert a["clinic_doctors"][0]["is_verified"] is True


# ---------------------------------------------------------------- walk-in token

def test_assign_token_refuses_doctor_without_chamber_at_clinic():
    clinic = make_clinic()
    outsider = make_doctor()
    ac = auth(APIClient(), make_assistant(clinic))
    r = ac.post("/api/v1/assistant/queue/assign-token/", {
        "patient_phone": "01710000077", "patient_name": "Walk In",
        "doctor_id": str(outsider.doctor_profile.id), "clinic_id": str(clinic.id),
    }, format="json")
    assert r.status_code == 400
    assert "does not hold a chamber" in r.data["error"]


# ---------------------------------------------------------------- QR sharing

def test_qr_generate_scope_and_revoke_by_share_id():
    patient, doctor = make_patient(), make_doctor()
    pc, gen, scan = _share_and_scan(patient, doctor, {
        "all_documents": False, "specific_document_ids": [], "vitals_90d": True, "active_medications": False,
    })
    # Fields EphemeralQrModal reads.
    assert {"share_id", "token", "qr_payload", "expires_at", "expires_in_seconds", "permitted_scope"} <= set(gen)
    assert f"share_id={gen['share_id']}" in gen["qr_payload"]
    assert gen["permitted_scope"]["all_documents"] is False
    assert gen["permitted_scope"]["active_medications"] is False
    assert scan["active_medications"] == [] or scan["permitted_scope"]["active_medications"] is False

    r = pc.post(f"/api/v1/sharing/{gen['share_id']}/revoke/")
    assert r.status_code == 200
    again = auth(APIClient(), doctor).post("/api/v1/sharing/scan/", {"token": gen["token"]}, format="json")
    assert again.status_code == 403 and again.data["code"] == "TOKEN_REVOKED"


def test_scan_payload_matches_brief_card():
    patient, doctor = make_patient(), make_doctor()
    pp = patient.patient_profile
    now = timezone.now()
    for i, v in enumerate(["6.0", "7.0", "8.0"]):
        BloodGlucoseLog.objects.create(patient=pp, glucose_value_mmol=Decimal(v), recorded_at=now - timedelta(days=i + 1))
    BloodGlucoseLog.objects.create(patient=pp, glucose_value_mmol=Decimal("3.1"), recorded_at=now - timedelta(days=5))
    Medication.objects.create(patient=pp, name="Metformin", strength="500 mg", dosage_pattern="1+0+1",
                              start_date=now.date(), review_status="CONFIRMED")
    _, _, scan = _share_and_scan(patient, doctor)

    assert scan["patient"]["id"] == str(pp.id) and scan["patient"]["name"] == patient.full_name
    brief = scan["ten_second_brief"]
    assert brief["glucose_readings_90d"] == 4
    assert brief["glucose_90_day_avg_mmol"] == 6.0
    assert brief["danger_alerts_count_90d"] >= 1
    assert brief["synthesis_source"] == "TEMPLATE"  # no OpenAI key in tests -> labelled, not "AI"
    assert [m["name"] for m in scan["active_medications"]] == ["Metformin"]


# ---------------------------------------------------------------- prescriptions

def test_interaction_check_with_generics_flags_warfarin_aspirin():
    patient, doctor = make_patient(), make_doctor()
    _share_and_scan(patient, doctor)
    r = auth(APIClient(), doctor).post("/api/v1/prescriptions/check-interactions/", {
        "patient_id": str(patient.patient_profile.id), "generics": ["Warfarin", "Aspirin"],
    }, format="json")
    assert r.status_code == 200
    assert r.data["has_contraindicated"] is True
    assert {"drug_a", "drug_b", "severity", "clinical_effect", "management_advice",
            "involves_existing_medication"} <= set(r.data["interactions"][0])


def test_interaction_check_empty_result_is_not_called_safe():
    patient, doctor = make_patient(), make_doctor()
    _share_and_scan(patient, doctor)
    r = auth(APIClient(), doctor).post("/api/v1/prescriptions/check-interactions/", {
        "patient_id": str(patient.patient_profile.id), "generics": ["Paracetamol"],
    }, format="json")
    assert r.data["status"] == "NO_KNOWN_INTERACTION" and "verify manually" in r.data["message"]


def test_prescription_create_with_canvas_payload():
    patient, doctor = make_patient(), make_doctor()
    _, _, scan = _share_and_scan(patient, doctor)
    payload = {  # exactly what PrescriptionCanvas sends
        "patient": scan["patient"]["id"], "family_member": None, "clinic": None,
        "chief_complaints": "Dizziness for 2 days", "clinical_findings": "BP 150/95",
        "diagnosis": "Type-2 Diabetes", "follow_up_date": (timezone.localdate() + timedelta(days=90)).isoformat(),
        "follow_up_notes": "Review after 3 months", "clinical_override_notes": "",
        "medications": [{
            "brand_name": "Comet", "generic_name": "Metformin", "strength": "500mg", "dosage_form": "Tablet",
            "frequency": "1+0+1", "timing_relation": "After Food", "duration_days": 30, "special_instructions": "",
        }],
    }
    r = auth(APIClient(), doctor).post("/api/v1/prescriptions/", payload, format="json")
    assert r.status_code == 201, r.content
    assert r.data["data"]["id"]
    # Medicines reach the patient as "awaiting review", matching the canvas footer text.
    assert Medication.objects.get(patient=patient.patient_profile, name="Comet").review_status == "PENDING_REVIEW"


def test_contraindicated_prescription_needs_override_note():
    patient, doctor = make_patient(), make_doctor()
    _, _, scan = _share_and_scan(patient, doctor)
    med = {"dosage_form": "Tablet", "frequency": "1+0+0", "timing_relation": "After Food",
           "duration_days": 7, "special_instructions": "", "strength": "5mg"}
    payload = {"patient": scan["patient"]["id"], "chief_complaints": "Palpitations", "diagnosis": "AF",
               "medications": [dict(med, brand_name="Warin", generic_name="Warfarin"),
                               dict(med, brand_name="Ecosprin", generic_name="Aspirin")]}
    dc = auth(APIClient(), doctor)
    r = dc.post("/api/v1/prescriptions/", payload, format="json")
    assert r.status_code == 400 and "clinical_override_notes" in r.data
    r = dc.post("/api/v1/prescriptions/", dict(payload, clinical_override_notes="Specialist INR monitoring"), format="json")
    assert r.status_code == 201, r.content


# ---------------------------------------------------------------- patient actions

def test_skip_dose_with_reason_alias():
    patient = make_patient()
    med = Medication.objects.create(patient=patient.patient_profile, name="Metformin", strength="500 mg",
                                    dosage_pattern="1+0+1", start_date=timezone.localdate(), review_status="CONFIRMED")
    rem = MedicationReminder.objects.create(medication=med, reminder_time=time(8, 0))
    pc = auth(APIClient(), patient)
    url = f"/api/v1/medications/reminders/{rem.id}/action/"
    assert pc.post(url, {"action": "SKIPPED"}, format="json").status_code == 400
    assert pc.post(url, {"action": "SKIPPED", "reason": "Side effects"}, format="json").status_code in (200, 201)


def test_bp_without_pulse_is_stored_as_unknown():
    patient = make_patient()
    r = auth(APIClient(), patient).post("/api/v1/health-logs/blood-pressure/",
                                        {"systolic_mmHg": 150, "diastolic_mmHg": 95}, format="json")
    assert r.status_code == 201, r.content
    assert patient.patient_profile.bp_logs.get().pulse_bpm is None


def test_danger_alert_acknowledge_clears_banner():
    patient = make_patient()
    BloodGlucoseLog.objects.create(patient=patient.patient_profile, glucose_value_mmol=Decimal("2.8"),
                                   recorded_at=timezone.now())
    pc = auth(APIClient(), patient)
    summary = pc.get("/api/v1/health-logs/vitals/summary/").data["data"]
    assert summary["unacknowledged_danger_alerts_count"] == 1
    alert = summary["active_danger_alerts"][0]
    assert {"id", "alert_type", "trigger_value", "instruction_text", "created_at"} <= set(alert)
    assert pc.post(f"/api/v1/health-logs/danger-alerts/{alert['id']}/acknowledge/").status_code == 200
    assert pc.get("/api/v1/health-logs/vitals/summary/").data["data"]["unacknowledged_danger_alerts_count"] == 0
    assert DangerAlert.objects.get(id=alert["id"]).is_acknowledged


# ---------------------------------------------------------------- Ask AI

def test_ask_ai_response_shape_matches_drawer():
    """api/ai.ts reads conversation_id, answer, is_refusal and cited_documents[{document_id,title,date}]."""
    from datetime import date
    from apps.documents.models import MedicalDocument
    patient = make_patient()
    doc = MedicalDocument.objects.create(
        patient=patient.patient_profile, title="CBC Report", document_type="LAB_REPORT", document_date=date(2025, 3, 10),
        file="x.pdf", processing_status="COMPLETED", raw_ocr_text="Complete Blood Count. Hemoglobin 11.2 gm/dl",
    )
    r = auth(APIClient(), patient).post("/api/v1/ai/ask/", {"question": "What was my hemoglobin?"}, format="json")
    assert r.status_code == 200, r.content
    assert {"conversation_id", "answer", "is_refusal", "cited_documents"} <= set(r.data)
    cited = [c for c in r.data["cited_documents"] if c.get("document_id")]
    assert cited and cited[0]["document_id"] == str(doc.id)
    assert {"document_id", "title", "date"} <= set(cited[0])


def test_profile_patch_language_only():
    """LanguageContext saves the choice with PATCH /auth/profile/ {preferred_language}."""
    user = make_patient()
    c = auth(APIClient(), user)
    r = c.patch("/api/v1/auth/profile/", {"preferred_language": "en"}, format="json")
    assert r.status_code == 200 and r.data["data"]["preferred_language"] == "en"
    assert c.patch("/api/v1/auth/profile/", {"preferred_language": "fr"}, format="json").status_code == 400
    r = c.patch("/api/v1/auth/profile/", {"role": "DOCTOR", "preferred_language": "bn"}, format="json")
    assert r.status_code == 403  # mass-assignment of identity/role fields is refused outright
    user.refresh_from_db()
    assert user.role == "PATIENT" and user.preferred_language == "en"
