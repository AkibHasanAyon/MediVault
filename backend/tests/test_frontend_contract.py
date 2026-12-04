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


# ---------------------------------------------------------------- appointments + intake

def _clinic_with_doctor(verified=True):
    clinic = make_clinic()
    doctor = make_doctor(verified=verified)
    ClinicDoctorAssociation.objects.create(clinic=clinic, doctor=doctor.doctor_profile, chamber_number="2",
                                           session_days="Sat, Mon", session_start_time="17:00", session_end_time="21:00")
    return clinic, doctor


def test_clinic_directory_lists_verified_doctors_only():
    clinic, doctor = _clinic_with_doctor()
    _, unverified = _clinic_with_doctor(verified=False)
    r = auth(APIClient(), make_patient()).get("/api/v1/clinics/directory/")
    assert r.status_code == 200
    rows = {c["id"]: c for c in r.data["data"]}
    assert str(clinic.id) in rows
    doc = rows[str(clinic.id)]["doctors"][0]
    assert doc["doctor_profile_id"] == str(doctor.doctor_profile.id)
    assert {"name", "specialty", "chamber_number", "session_days", "session_start_time", "session_end_time"} <= set(doc)
    listed = {d["doctor_profile_id"] for c in r.data["data"] for d in c["doctors"]}
    assert str(unverified.doctor_profile.id) not in listed


def test_booking_rules_and_pre_visit_intake():
    clinic, doctor = _clinic_with_doctor()
    other_clinic = make_clinic()
    patient = make_patient()
    pc = auth(APIClient(), patient)
    base = {"doctor": str(doctor.doctor_profile.id), "clinic": str(clinic.id),
            "scheduled_date": str(timezone.localdate() + timedelta(days=2)), "slot_time": "18:00"}
    assert pc.post("/api/v1/appointments/", dict(base, clinic=str(other_clinic.id)), format="json").status_code == 400
    assert pc.post("/api/v1/appointments/", dict(base, scheduled_date=str(timezone.localdate() - timedelta(days=1))), format="json").status_code == 400
    r = pc.post("/api/v1/appointments/", base, format="json")
    assert r.status_code == 201, r.content
    appt = r.data
    assert appt["status"] == "BOOKED" and appt["doctor_name"] == doctor.full_name and appt["clinic_name"] == clinic.name

    assert pc.get(f"/api/v1/appointments/{appt['id']}/pre-summary/").status_code == 404
    r = pc.post(f"/api/v1/appointments/{appt['id']}/pre-summary/", {
        "primary_concern": "Dizzy in the mornings", "reported_symptoms": "Headache, tiredness",
        "medication_side_effects": "",
    }, format="json")
    assert r.status_code == 201, r.content
    assert r.data["data"]["ai_synthesized_brief"]
    listed = pc.get("/api/v1/appointments/").data
    rows = listed.get("results", listed) if isinstance(listed, dict) else listed
    assert rows[0]["pre_summary"] is not None

    assert pc.delete(f"/api/v1/appointments/{appt['id']}/").status_code == 204
    again = pc.get(f"/api/v1/appointments/{appt['id']}/").data
    assert again["status"] == "CANCELLED"


# ---------------------------------------------------------------- monthly reports

def test_monthly_report_generate_list_download():
    patient = make_patient()
    pc = auth(APIClient(), patient)
    today = timezone.localdate()
    r = pc.post("/api/v1/reports/generate/", {"year": today.year, "month": today.month}, format="json")
    assert r.status_code == 201, r.content
    rep = r.data["data"]
    assert {"id", "report_year", "report_month", "report_title", "glucose_readings_count", "is_insufficient_data",
            "ai_summary_narrative", "narrative_source", "pdf_url"} <= set(rep)
    assert rep["narrative_source"] == "INSUFFICIENT" and rep["is_insufficient_data"] is True
    listed = pc.get("/api/v1/reports/").data
    rows = listed.get("results", listed) if isinstance(listed, dict) else listed
    assert [x["id"] for x in rows] == [rep["id"]]
    d = pc.get(f"/api/v1/reports/{rep['id']}/download/")
    assert d.status_code == 200 and d["Content-Type"] == "application/pdf"


def test_monthly_report_template_narrative_is_labelled():
    patient = make_patient()
    pp = patient.patient_profile
    now = timezone.now()
    for i in range(6):
        BloodGlucoseLog.objects.create(patient=pp, glucose_value_mmol=Decimal("6.5"), recorded_at=now - timedelta(hours=i))
    today = timezone.localdate()
    r = auth(APIClient(), patient).post("/api/v1/reports/generate/", {"year": today.year, "month": today.month}, format="json")
    assert r.status_code == 201, r.content
    assert r.data["data"]["narrative_source"] == "TEMPLATE"  # no OpenAI key in tests


def test_intake_brief_separates_unconfirmed_medicines():
    clinic, doctor = _clinic_with_doctor()
    patient = make_patient()
    pp = patient.patient_profile
    today = timezone.localdate()
    Medication.objects.create(patient=pp, name="Metformin", strength="500 mg", dosage_pattern="1+0+1",
                              start_date=today, review_status="CONFIRMED")
    Medication.objects.create(patient=pp, name="Warin", strength="5 mg", dosage_pattern="1+0+0", start_date=today,
                              provenance="CLINICIAN_AUTHORED", review_status="PENDING_REVIEW")
    pc = auth(APIClient(), patient)
    appt = pc.post("/api/v1/appointments/", {"doctor": str(doctor.doctor_profile.id), "clinic": str(clinic.id),
                                             "scheduled_date": str(today + timedelta(days=1))}, format="json").data
    brief = pc.post(f"/api/v1/appointments/{appt['id']}/pre-summary/", {
        "primary_concern": "Review", "reported_symptoms": "None new"}, format="json").data["data"]["ai_synthesized_brief"]
    assert "Active Medications: Metformin 500 mg (1+0+1); awaiting patient confirmation: Warin 5 mg (1+0+0)" in brief


# ---------------------------------------------------------------- step 5: logging, alerts, doctor appointments

def test_reading_time_cannot_be_in_the_future():
    pc = auth(APIClient(), make_patient())
    future = (timezone.now() + timedelta(hours=2)).isoformat()
    past = (timezone.now() - timedelta(hours=3)).isoformat()
    r = pc.post("/api/v1/health-logs/glucose/", {"glucose_value_mmol": "6.1", "reading_type": "BEDTIME", "recorded_at": future}, format="json")
    assert r.status_code == 400 and "recorded_at" in r.data
    r = pc.post("/api/v1/health-logs/glucose/", {"glucose_value_mmol": "6.1", "reading_type": "BEDTIME", "recorded_at": past,
                                                 "notes": "after dinner walk"}, format="json")
    assert r.status_code == 201, r.content
    r = pc.post("/api/v1/health-logs/symptoms/", {"symptom_tags": "Dizziness, Headache", "severity": "MODERATE",
                                                  "notes": "worse in the morning", "recorded_at": past}, format="json")
    assert r.status_code == 201, r.content
    assert pc.post("/api/v1/health-logs/symptoms/", {"symptom_tags": "Dizziness", "severity": "MILD", "recorded_at": future},
                   format="json").status_code == 400


def test_danger_alert_history_lists_acknowledged_too():
    patient = make_patient()
    BloodGlucoseLog.objects.create(patient=patient.patient_profile, glucose_value_mmol=Decimal("2.9"), recorded_at=timezone.now())
    pc = auth(APIClient(), patient)
    alert = DangerAlert.objects.get(patient=patient.patient_profile)
    pc.post(f"/api/v1/health-logs/danger-alerts/{alert.id}/acknowledge/")
    rows = pc.get("/api/v1/health-logs/danger-alerts/").data
    rows = rows.get("results", rows) if isinstance(rows, dict) else rows
    assert [(r["id"], r["is_acknowledged"]) for r in rows] == [(str(alert.id), True)]
    assert {"alert_type", "threshold_rule", "trigger_value", "created_at"} <= set(rows[0])


def test_doctor_appointment_list_names_the_patient_and_reads_intake():
    clinic, doctor = _clinic_with_doctor()
    patient = make_patient(name="Booked Patient")
    pc = auth(APIClient(), patient)
    appt = pc.post("/api/v1/appointments/", {"doctor": str(doctor.doctor_profile.id), "clinic": str(clinic.id),
                                             "scheduled_date": str(timezone.localdate())}, format="json").data
    pc.post(f"/api/v1/appointments/{appt['id']}/pre-summary/", {"primary_concern": "Chest tightness",
                                                                "reported_symptoms": "On stairs"}, format="json")
    dc = auth(APIClient(), doctor)
    rows = dc.get("/api/v1/appointments/").data
    rows = rows.get("results", rows) if isinstance(rows, dict) else rows
    assert rows[0]["patient_name"] == "Booked Patient" and rows[0]["pre_summary"]
    intake = dc.get(f"/api/v1/appointments/{appt['id']}/pre-summary/")
    assert intake.status_code == 200 and intake.data["data"]["primary_concern"] == "Chest tightness"
    # Another doctor cannot read it.
    other = auth(APIClient(), make_doctor())
    assert other.get(f"/api/v1/appointments/{appt['id']}/pre-summary/").status_code == 404


def test_report_carries_adherence_denominator():
    patient = make_patient()
    pc = auth(APIClient(), patient)
    prev = (timezone.localdate().replace(day=1) - timedelta(days=1))
    Medication.objects.create(patient=patient.patient_profile, name="Metformin", strength="500 mg", dosage_pattern="1+0+1",
                              start_date=prev.replace(day=1), review_status="CONFIRMED")
    rep = pc.post("/api/v1/reports/generate/", {"year": prev.year, "month": prev.month}, format="json").data["data"]
    assert "doses_taken" in rep and "doses_scheduled" in rep


# ---------------------------------------------------------------- step 6: medication details

def test_medication_history_and_stats_for_details_page():
    patient = make_patient()
    med = Medication.objects.create(patient=patient.patient_profile, name="Metformin", strength="500 mg",
                                    dosage_pattern="1+0+1", start_date=timezone.localdate() - timedelta(days=3),
                                    review_status="CONFIRMED")
    rem = MedicationReminder.objects.create(medication=med, reminder_time=time(8, 0))
    pc = auth(APIClient(), patient)
    pc.post(f"/api/v1/medications/reminders/{rem.id}/action/", {"action": "SKIPPED", "reason": "Side effects"}, format="json")
    h = pc.get(f"/api/v1/medications/{med.id}/history/?days=30")
    assert h.status_code == 200
    assert [(x["action"], x["skip_reason"]) for x in h.data["data"]] == [("SKIPPED", "Side effects")]
    st = pc.get(f"/api/v1/medications/adherence-stats/?medication_id={med.id}&days=30")
    assert st.status_code == 200 and {"taken_count", "skipped_count", "scheduled_doses", "adherence_percentage"} <= set(st.data["data"])
    # Another patient cannot read it.
    assert auth(APIClient(), make_patient()).get(f"/api/v1/medications/{med.id}/history/").status_code == 404


def test_reminder_action_records_the_slot_time_not_the_click_time():
    patient = make_patient()
    med = Medication.objects.create(patient=patient.patient_profile, name="Metformin", strength="500 mg",
                                    dosage_pattern="1+0+1", start_date=timezone.localdate(), review_status="CONFIRMED")
    rem = MedicationReminder.objects.create(medication=med, reminder_time=time(8, 0))
    pc = auth(APIClient(), patient)
    pc.post(f"/api/v1/medications/reminders/{rem.id}/action/", {"action": "TAKEN"}, format="json")
    log = med.adherence_logs.get()
    local = timezone.localtime(log.scheduled_time)
    assert (local.date(), local.time()) == (timezone.localdate(), time(8, 0))
    # Pressing again the same day updates the same slot rather than adding a second dose.
    pc.post(f"/api/v1/medications/reminders/{rem.id}/action/", {"action": "SKIPPED", "reason": "Forgot"}, format="json")
    assert med.adherence_logs.count() == 1 and med.adherence_logs.get().action == "SKIPPED"


# ---------------------------------------------------------------- step 7: walk-in lookup, document files

def test_walkin_lookup_masks_identity_and_shows_active_tokens():
    clinic, doctor = _clinic_with_doctor()
    ac = auth(APIClient(), make_assistant(clinic))
    patient = make_patient(name="Rahim Uddin Ahmed")
    from apps.patients.models import FamilyMember
    FamilyMember.objects.create(primary_account=patient.patient_profile, full_name="Ayesha Ahmed", relationship="CHILD")
    r = ac.get("/api/v1/assistant/queue/patients/lookup/", {"phone": patient.phone_number})
    assert r.status_code == 200 and r.data["found"] is True
    assert r.data["patient"]["display_name"] == "Rahim A."
    assert [m["first_name"] for m in r.data["patient"]["family_members"]] == ["Ayesha"]
    assert "email" not in str(r.data) and "glucose" not in str(r.data).lower()
    assert r.data["active_tokens_today"] == []
    ac.post("/api/v1/assistant/queue/assign-token/", {"patient_phone": patient.phone_number, "doctor_id": str(doctor.doctor_profile.id),
                                                      "clinic_id": str(clinic.id)}, format="json")
    r = ac.get("/api/v1/assistant/queue/patients/lookup/", {"phone": patient.phone_number})
    assert [t["token"] for t in r.data["active_tokens_today"]] == ["A-001"]
    assert ac.get("/api/v1/assistant/queue/patients/lookup/", {"phone": "01799999999"}).data["found"] is False
    assert ac.get("/api/v1/assistant/queue/patients/lookup/", {"phone": "12345"}).status_code == 400
    assert auth(APIClient(), make_patient()).get("/api/v1/assistant/queue/patients/lookup/", {"phone": patient.phone_number}).status_code == 403


def test_document_file_requires_owner_or_active_share():
    from django.core.files.base import ContentFile
    from apps.documents.models import MedicalDocument
    from apps.sharing.models import ShareAuditLog
    from datetime import date
    patient, doctor = make_patient(), make_doctor()
    doc = MedicalDocument.objects.create(patient=patient.patient_profile, title="CBC", document_type="LAB_REPORT",
                                         document_date=date(2025, 1, 1), processing_status="COMPLETED")
    doc.file.save("cbc.png", ContentFile(b"\x89PNG\r\n\x1a\nfake"), save=True)
    detail = auth(APIClient(), patient).get(f"/api/v1/documents/{doc.id}/").data
    assert detail["file_url"] == f"/api/v1/documents/{doc.id}/file/"
    r = auth(APIClient(), patient).get(f"/api/v1/documents/{doc.id}/file/")
    assert r.status_code == 200 and r["Content-Type"] == "image/png" and "no-store" in r["Cache-Control"]
    assert APIClient().get(f"/api/v1/documents/{doc.id}/file/").status_code == 401
    assert auth(APIClient(), make_patient()).get(f"/api/v1/documents/{doc.id}/file/").status_code == 404
    dc = auth(APIClient(), doctor)
    assert dc.get(f"/api/v1/documents/{doc.id}/file/").status_code == 404  # no share yet
    _share_and_scan(patient, doctor)
    assert dc.get(f"/api/v1/documents/{doc.id}/file/").status_code == 200
    assert ShareAuditLog.objects.filter(action_summary="Opened original document file").exists()
    # The raw media path is not served.
    assert APIClient().get("/" + doc.file.url.lstrip("/")).status_code == 404


def test_walkin_for_family_member_and_foreign_member_refused():
    clinic, doctor = _clinic_with_doctor()
    ac = auth(APIClient(), make_assistant(clinic))
    from apps.patients.models import FamilyMember
    patient, stranger = make_patient(), make_patient()
    child = FamilyMember.objects.create(primary_account=patient.patient_profile, full_name="Ayesha", relationship="CHILD")
    other_child = FamilyMember.objects.create(primary_account=stranger.patient_profile, full_name="Other", relationship="CHILD")
    base = {"patient_phone": patient.phone_number, "doctor_id": str(doctor.doctor_profile.id), "clinic_id": str(clinic.id)}
    r = ac.post("/api/v1/assistant/queue/assign-token/", dict(base, family_member_id=str(other_child.id)), format="json")
    assert r.status_code == 400
    r = ac.post("/api/v1/assistant/queue/assign-token/", dict(base, family_member_id=str(child.id)), format="json")
    assert r.status_code == 201 and r.data["data"]["family_member_name"] == "Ayesha"
    # The account holder can still get their own token the same day.
    assert ac.post("/api/v1/assistant/queue/assign-token/", base, format="json").status_code == 201
    patient.refresh_from_db()
    assert patient.full_name != "Walk-in Patient"  # existing name untouched


def test_change_reminder_times_for_confirmed_medicine():
    patient = make_patient()
    med = Medication.objects.create(patient=patient.patient_profile, name="Metformin", strength="500 mg",
                                    dosage_pattern="1+0+1", start_date=timezone.localdate(), review_status="CONFIRMED")
    old = MedicationReminder.objects.create(medication=med, reminder_time=time(8, 0))
    pc = auth(APIClient(), patient)
    r = pc.post(f"/api/v1/medications/{med.id}/reminders/", {"reminder_times": ["07:30", "20:00"]}, format="json")
    assert r.status_code == 200, r.content
    enabled = sorted(x["reminder_time"][:5] for x in r.data["data"]["reminders"] if x["is_enabled"])
    assert enabled == ["07:30", "20:00"]
    old.refresh_from_db()
    assert old.is_enabled is False  # kept for history, just switched off
    r = pc.post(f"/api/v1/medications/{med.id}/reminders/", {"reminder_times": []}, format="json")
    assert [x for x in r.data["data"]["reminders"] if x["is_enabled"]] == []
    pending = Medication.objects.create(patient=patient.patient_profile, name="New", strength="5 mg", dosage_pattern="1+0+0",
                                        start_date=timezone.localdate(), review_status="PENDING_REVIEW")
    assert pc.post(f"/api/v1/medications/{pending.id}/reminders/", {"reminder_times": ["08:00"]}, format="json").status_code == 409
    assert auth(APIClient(), make_patient()).post(f"/api/v1/medications/{med.id}/reminders/", {"reminder_times": []},
                                                  format="json").status_code == 404


def test_registration_requires_phone_and_consent_and_profile_reports_it():
    c = APIClient()
    r = c.post("/api/v1/auth/register/", {"email": "x1@example.com", "full_name": "No Phone", "role": "PATIENT",
                                          "accept_terms": True}, format="json")
    assert r.status_code == 400 and "phone_number" in r.data["errors"]
    r = c.post("/api/v1/auth/register/", {"phone_number": "01788000001", "email": "nc@example.com", "full_name": "No Consent",
                                          "role": "PATIENT"}, format="json")
    assert r.status_code == 400 and "accept_terms" in r.data["errors"]
    r = c.post("/api/v1/auth/register/", {"phone_number": "01788000003", "full_name": "No Email", "role": "PATIENT",
                                          "accept_terms": True}, format="json")
    assert r.status_code == 400 and "email" in r.data["errors"]
    r = c.post("/api/v1/auth/register/", {"phone_number": "01788000002", "email": "fine@example.com", "full_name": "Fine",
                                          "role": "PATIENT", "accept_terms": True}, format="json")
    assert r.status_code == 201, r.content
    legacy = make_patient()  # existing account, never accepted
    lc = auth(APIClient(), legacy)
    prof = lc.get("/api/v1/auth/profile/").data["data"]
    assert prof["terms_accepted"] is False and prof["terms_version_current"]
    assert lc.post("/api/v1/auth/consent/", {"version": "old"}, format="json").status_code == 400
    r = lc.post("/api/v1/auth/consent/", {"version": prof["terms_version_current"]}, format="json")
    assert r.status_code == 200 and r.data["data"]["terms_accepted"] is True


def test_in_app_notifications_for_patient_events():
    from apps.notifications.models import Notification
    patient, doctor = make_patient(), make_doctor()
    BloodGlucoseLog.objects.create(patient=patient.patient_profile, glucose_value_mmol=Decimal("2.7"), recorded_at=timezone.now())
    _share_and_scan(patient, doctor)
    pc = auth(APIClient(), patient)
    r = pc.get("/api/v1/notifications/")
    kinds = {n["kind"] for n in r.data["data"]}
    assert {"DANGER_ALERT", "RECORDS_OPENED"} <= kinds and r.data["unread_count"] >= 2
    first = r.data["data"][0]["id"]
    assert pc.post(f"/api/v1/notifications/{first}/read/").data["data"]["is_read"] is True
    assert pc.post("/api/v1/notifications/read-all/").status_code == 200
    assert pc.get("/api/v1/notifications/").data["unread_count"] == 0
    # Another user cannot read or mark them.
    other = auth(APIClient(), make_patient())
    assert other.get("/api/v1/notifications/").data["data"] == []
    assert other.post(f"/api/v1/notifications/{first}/read/").status_code == 404
    assert Notification.objects.filter(user=patient).count() >= 2


def test_assign_token_refuses_unverified_doctor():
    clinic, pending = _clinic_with_doctor(verified=False)
    ac = auth(APIClient(), make_assistant(clinic))
    r = ac.post("/api/v1/assistant/queue/assign-token/", {
        "patient_phone": "01710000078", "patient_name": "Walk In",
        "doctor_id": str(pending.doctor_profile.id), "clinic_id": str(clinic.id),
    }, format="json")
    assert r.status_code == 400 and r.data["code"] == "DOCTOR_NOT_VERIFIED"


def test_danger_alert_acknowledgement_is_audited_once():
    patient = make_patient()
    BloodGlucoseLog.objects.create(patient=patient.patient_profile, glucose_value_mmol=Decimal("2.8"), recorded_at=timezone.now())
    alert = DangerAlert.objects.get(patient=patient.patient_profile)
    pc = auth(APIClient(), patient)
    r = pc.post(f"/api/v1/health-logs/danger-alerts/{alert.id}/acknowledge/")
    assert r.data["data"]["acknowledged_at"] and r.data["data"]["acknowledged_by_name"] == patient.full_name
    first = DangerAlert.objects.get(id=alert.id).acknowledged_at
    pc.post(f"/api/v1/health-logs/danger-alerts/{alert.id}/acknowledge/")
    again = DangerAlert.objects.get(id=alert.id)
    assert again.acknowledged_at == first and again.acknowledged_by_id == patient.id


def test_upload_without_date_uses_dhaka_day(settings):
    from unittest import mock
    from datetime import datetime, timezone as dt_tz
    from django.core.files.uploadedfile import SimpleUploadedFile
    patient = make_patient()
    pc = auth(APIClient(), patient)
    # 21:30 UTC on 3 Dec is 03:30 on 4 Dec in Dhaka.
    fake_now = datetime(2026, 12, 3, 21, 30, tzinfo=dt_tz.utc)
    with mock.patch("django.utils.timezone.now", return_value=fake_now), \
         mock.patch("apps.documents.views.dispatch_document_processing", return_value=None):
        f = SimpleUploadedFile("scan.pdf", b"%PDF-1.4\n%%EOF\n", content_type="application/pdf")
        r = pc.post("/api/v1/documents/upload/", {"file": f, "title": "Night scan"}, format="multipart")
    assert r.status_code in (200, 201, 202), r.content
    from apps.documents.models import MedicalDocument
    assert str(MedicalDocument.objects.get(patient=patient.patient_profile).document_date) == "2026-12-04"


def test_ai_extraction_keeps_patient_entered_type_and_date():
    from datetime import date
    from unittest import mock
    from django.core.files.base import ContentFile
    from apps.documents.models import MedicalDocument
    from apps.documents.tasks import run_document_ocr_pipeline
    patient = make_patient()
    ai = {"document_type": "PRESCRIPTION", "document_date": "2026-10-18", "title": "AI title", "medications": []}

    def make(**kw):
        d = MedicalDocument(patient=patient.patient_profile, **kw)
        d.file.save("x.pdf", ContentFile(b"%PDF-1.4\n%%EOF\n"), save=True)
        return d

    chosen = make(title="My lab", document_type="LAB_REPORT", document_date=date(2026, 9, 1), document_date_source="PATIENT")
    unknown = make(title="", document_type="OTHER", document_date=date(2026, 12, 4), document_date_source="UPLOAD_DAY")
    with mock.patch("apps.documents.tasks.OCRService.extract_text_from_image", return_value={"raw_text": "Rx text"}), \
         mock.patch("apps.documents.tasks.OpenAIService.extract_clinical_entities", return_value=ai):
        assert run_document_ocr_pipeline(str(chosen.id)) and run_document_ocr_pipeline(str(unknown.id))
    chosen.refresh_from_db(); unknown.refresh_from_db()
    assert (chosen.document_type, str(chosen.document_date), chosen.document_date_source, chosen.title) == \
        ("LAB_REPORT", "2026-09-01", "PATIENT", "My lab")
    assert (unknown.document_type, str(unknown.document_date), unknown.document_date_source) == \
        ("PRESCRIPTION", "2026-10-18", "EXTRACTED")
    # Confirming records when; the detail payload carries both fields.
    pc = auth(APIClient(), patient)
    r = pc.put(f"/api/v1/documents/{unknown.id}/review/", {"document_date": "2026-10-17"}, format="json")
    assert r.status_code == 200 and r.data["data"]["confirmed_at"] and r.data["data"]["document_date_source"] == "PATIENT"


def test_codes_are_email_only():
    from django.core import mail
    from apps.accounts.models import User
    c = APIClient()
    # A phone-only account (e.g. created at a clinic desk) gets a clear answer, not a fake "sent".
    User.objects.create_user(phone_number="+8801788000010", full_name="Desk Only", role="PATIENT")
    r = c.post("/api/v1/auth/otp/request/", {"phone_number": "01788000010"}, format="json")
    assert r.status_code == 409 and r.data["code"] == "NO_EMAIL_ON_ACCOUNT"
    # Signing in by phone emails the code to the account and never reveals the address.
    User.objects.create_user(phone_number="+8801788000011", full_name="Has Email", role="PATIENT", email="he@example.com")
    mail.outbox.clear()
    r = c.post("/api/v1/auth/otp/request/", {"phone_number": "01788000011"}, format="json")
    assert r.status_code == 200 and r.data["data"]["channel"] == "email"
    assert "he@example.com" not in str(r.data) and mail.outbox[-1].to == ["he@example.com"]


def test_sms_is_never_reported_sent_in_production(settings):
    from apps.notifications.services import SMSGatewayService
    settings.DEBUG = False
    settings.SMS_API_KEY = "configured-but-no-provider"
    assert SMSGatewayService.send_sms("+8801700000000", "MediVault: code 123456") is False


def test_walkin_desk_can_add_email_for_new_patient_only():
    from apps.accounts.models import User
    clinic, doctor = _clinic_with_doctor()
    ac = auth(APIClient(), make_assistant(clinic))
    base = {"doctor_id": str(doctor.doctor_profile.id), "clinic_id": str(clinic.id), "patient_name": "Walk In"}
    r = ac.post("/api/v1/assistant/queue/assign-token/", dict(base, patient_phone="01788000020", patient_email="bad"), format="json")
    assert r.status_code == 400 and "patient_email" in r.data
    r = ac.post("/api/v1/assistant/queue/assign-token/", dict(base, patient_phone="01788000020", patient_email="Walk@Example.com"), format="json")
    assert r.status_code == 201, r.content
    assert User.objects.get(phone_number="+8801788000020").email == "walk@example.com"
    # Existing accounts are never changed from the desk.
    existing = make_patient()
    old = existing.email
    ac.post("/api/v1/assistant/queue/assign-token/", dict(base, patient_phone=existing.phone_number, patient_email="new@example.com"), format="json")
    existing.refresh_from_db()
    assert existing.email == old


def test_admin_approves_doctor_and_assistant_with_audit_and_notice():
    from django.test import Client
    from apps.accounts.models import User
    from apps.clinics.models import ClinicAssistantProfile
    from apps.notifications.models import Notification
    admin_user = User.objects.create_superuser(phone_number="+8801788000099", full_name="Admin", password="Adm1n!Pass#2026",
                                               email="admin@example.com")
    doc = make_doctor(verified=False)
    clinic = make_clinic()
    assistant = make_assistant(clinic)
    ap = assistant.assistant_profile
    ap.is_active = False
    ap.save()
    c = Client()
    c.force_login(admin_user)
    r = c.post("/admin/doctors/doctorprofile/", {"action": "approve_selected", "_selected_action": [str(doc.doctor_profile.id)]})
    assert r.status_code == 302
    doc.doctor_profile.refresh_from_db()
    assert doc.doctor_profile.is_verified_practitioner and doc.doctor_profile.verified_by_id == admin_user.id and doc.doctor_profile.verified_at
    r = c.post("/admin/clinics/clinicassistantprofile/", {"action": "approve_selected", "_selected_action": [str(ap.id)]})
    ap.refresh_from_db()
    assert ap.is_active and ap.approved_by_id == admin_user.id
    assert Notification.objects.filter(user=doc, kind="ACCOUNT_APPROVED").exists()
    assert Notification.objects.filter(user=assistant, kind="ACCOUNT_APPROVED").exists()
    prof = auth(APIClient(), assistant).get("/api/v1/auth/profile/").data["data"]
    assert prof["desk_active"] is True
    assert auth(APIClient(), doc).get("/api/v1/auth/profile/").data["data"]["verified_at"]


def test_assistant_sign_up_names_an_active_clinic():
    clinic = make_clinic()
    c = APIClient()
    pub = c.get("/api/v1/clinics/public/")
    assert pub.status_code == 200 and any(x["id"] == str(clinic.id) for x in pub.data["data"])
    assert set(pub.data["data"][0]) == {"id", "name", "branch"}
    base = {"full_name": "Desk Person", "role": "ASSISTANT", "accept_terms": True}
    r = c.post("/api/v1/auth/register/", dict(base, phone_number="01788000030", email="d1@example.com"), format="json")
    assert r.status_code == 400 and "clinic_id" in r.data["errors"]
    r = c.post("/api/v1/auth/register/", dict(base, phone_number="01788000031", email="d2@example.com", clinic_id=str(clinic.id)), format="json")
    assert r.status_code == 201, r.content
    from apps.accounts.models import User
    ap = User.objects.get(email="d2@example.com").assistant_profile
    assert ap.clinic_id == clinic.id and ap.is_active is False  # waits for an administrator


def test_doctor_sets_personal_alert_ranges_only_during_a_visit():
    from apps.health_logs.models import BloodPressureLog
    from apps.notifications.models import Notification
    from apps.sharing.models import ShareAuditLog
    patient, doctor = make_patient(), make_doctor()
    pid = str(patient.patient_profile.id)
    url = f"/api/v1/doctor/patients/{pid}/alert-ranges/"
    dc = auth(APIClient(), doctor)
    # No visit (no active share) -> refused; unverified doctors never.
    r = dc.put(url, {"glucose_fasting_high": 7.0, "reason": "Elderly, avoid lows"}, format="json")
    assert r.status_code == 403 and r.data["code"] == "NO_ACTIVE_CONSULTATION"
    assert auth(APIClient(), make_doctor(verified=False)).get(url).status_code == 403
    _share_and_scan(patient, doctor)
    # Emergency levels can only become more sensitive; reason required; ranges must be coherent.
    r = dc.put(url, {"glucose_danger_low": 3.5, "bp_crisis_systolic": 190}, format="json")
    assert r.status_code == 400 and {"glucose_danger_low", "bp_crisis_systolic", "reason"} <= set(r.data["errors"])
    r = dc.put(url, {"bp_systolic_high": 120, "bp_systolic_low": 110, "bp_crisis_systolic": 160, "reason": "check order"}, format="json")
    assert r.status_code == 200  # 110 < 120 <= 160 is coherent
    r = dc.put(url, {"glucose_low": 3.9, "glucose_danger_low": 4.5, "reason": "x" * 6}, format="json")
    assert r.status_code == 400 and "glucose_low" in r.data["errors"]
    r = dc.put(url, {"glucose_fasting_high": 7.0, "glucose_danger_low": 4.5, "glucose_low": 5.0,
                     "bp_systolic_high": 150, "bp_diastolic_high": 90, "reason": "Elderly patient: avoid lows"}, format="json")
    assert r.status_code == 200, r.content
    d = r.data["data"]
    assert d["is_custom"] and d["values"]["glucose_fasting_high"] == 7.0 and d["set_by_name"] == doctor.full_name
    assert "bp_systolic_low" not in d["custom_fields"]  # the earlier override was replaced, not merged
    # The patient sees them (read-only), is notified, and the access log records the change.
    pc = auth(APIClient(), patient)
    mine = pc.get("/api/v1/health-logs/alert-ranges/").data["data"]
    assert mine["is_custom"] and mine["reason"] == "Elderly patient: avoid lows"
    assert Notification.objects.filter(user=patient, kind="ALERT_RANGES").exists()
    assert ShareAuditLog.objects.filter(action_summary="Changed personal alert ranges").exists()
    # New readings use them: 4.3 is an emergency now (would only be a warning by default)...
    BloodGlucoseLog.objects.create(patient=patient.patient_profile, glucose_value_mmol=Decimal("4.3"), recorded_at=timezone.now())
    alert = DangerAlert.objects.get(patient=patient.patient_profile)
    assert alert.alert_type == "HYPOGLYCEMIA" and alert.trigger_value == "4.3 mmol/L"
    # ...6.5 fasting is within target, and 145/85 BP is within target.
    g = pc.post("/api/v1/health-logs/glucose/", {"glucose_value_mmol": "6.5", "measurement_context": "FASTING",
                                                 "recorded_at": timezone.now().isoformat()}, format="json")
    assert g.status_code == 201, g.content
    payload = g.data.get("data", g.data)
    assert payload["clinical_assessment"]["status"] == "WITHIN_TARGET", payload["clinical_assessment"]
    bp = BloodPressureLog.objects.create(patient=patient.patient_profile, systolic_mmHg=145, diastolic_mmHg=85, recorded_at=timezone.now())
    from apps.health_logs.serializers import BloodPressureLogSerializer
    a = BloodPressureLogSerializer(bp).data["clinical_assessment"]
    assert a["status"] == "WITHIN_TARGET" and a["range_source"] == "DOCTOR"
    # Family members keep the general ranges.
    from apps.patients.models import FamilyMember
    child = FamilyMember.objects.create(primary_account=patient.patient_profile, full_name="Kid", relationship="CHILD")
    assert pc.get(f"/api/v1/health-logs/alert-ranges/?family_member_id={child.id}").data["data"]["is_custom"] is False
    # Reset to general ranges.
    assert dc.delete(url).data["data"]["is_custom"] is False
    assert pc.get("/api/v1/health-logs/alert-ranges/").data["data"]["is_custom"] is False


def test_general_ranges_behave_as_before():
    from apps.health_logs.alert_engine import DangerAlertEngine as E
    assert E.is_glucose_danger(Decimal("3.8")) and not E.is_glucose_danger(Decimal("3.9"))
    assert E.is_bp_crisis(181, 80) and not E.is_bp_crisis(180, 120)
    assert E.assess_glucose(Decimal("5.6"), "FASTING")["status"] != "NORMAL"
    assert E.assess_blood_pressure(130, 85)["status"] == "STAGE_1_HYPERTENSION"


def test_ask_ai_context_is_real_and_per_person():
    from apps.ai_services.context import build_profile_context
    from apps.patients.models import FamilyMember
    patient = make_patient()
    pp = patient.patient_profile
    child = FamilyMember.objects.create(primary_account=pp, full_name="Kid Ahmed", relationship="CHILD")
    Medication.objects.create(patient=pp, name="Metformin", strength="500 mg", dosage_pattern="1+0+1",
                              start_date=timezone.localdate(), review_status="CONFIRMED")
    Medication.objects.create(patient=pp, name="Unchecked", strength="5 mg", dosage_pattern="1+0+0",
                              start_date=timezone.localdate(), review_status="PENDING_REVIEW")
    BloodGlucoseLog.objects.create(patient=pp, glucose_value_mmol=Decimal("6.1"), recorded_at=timezone.now())
    BloodGlucoseLog.objects.create(patient=pp, family_member=child, glucose_value_mmol=Decimal("9.9"), recorded_at=timezone.now())
    mine = build_profile_context(pp)
    assert "Metformin 500 mg 1+0+1" in mine and "Unchecked" not in mine and "6.1 mmol/L" in mine and "9.9" not in mine
    kids = build_profile_context(pp, child)
    assert "Person: Kid Ahmed" in kids and "9.9 mmol/L" in kids and "Metformin" not in kids and "6.1" not in kids


def test_ask_ai_modes_history_and_citations():
    from django.core.files.base import ContentFile
    from apps.documents.models import MedicalDocument, DocumentEntity
    from apps.patients.models import FamilyMember
    patient = make_patient()
    pp = patient.patient_profile
    pc = auth(APIClient(), patient)
    doc = MedicalDocument(patient=pp, title="Lipid Profile", document_type="LAB_REPORT", document_date=timezone.localdate(),
                          processing_status="COMPLETED")
    doc.file.save("lipid.pdf", ContentFile(b"%PDF-1.4\n%%EOF\n"), save=True)
    DocumentEntity.objects.create(document=doc, entity_type="LAB_TEST", entity_name="Total cholesterol", entity_value="5.4", unit="mmol/L")
    # Explain this record: only that record, cited, no interpretation offline.
    r = pc.post("/api/v1/ai/ask/", {"question": "Can you explain these results?", "document_id": str(doc.id), "language": "en"}, format="json")
    assert r.status_code == 200, r.content
    assert r.data["mode"] == "DOCUMENT" and [c["document_id"] for c in r.data["cited_documents"]] == [str(doc.id)]
    assert "**Total cholesterol**: 5.4 mmol/L" in r.data["answer"] and "reference range not provided" in r.data["answer"]
    conv_id = r.data["conversation_id"]
    # A follow-up keeps the record mode even if the client asks for something else.
    r2 = pc.post("/api/v1/ai/ask/", {"question": "What should I ask my doctor?", "conversation_id": conv_id, "mode": "GENERAL",
                                     "language": "en"}, format="json")
    assert r2.data["mode"] == "DOCUMENT"
    # General education: nothing personal, no citations.
    g = pc.post("/api/v1/ai/ask/", {"question": "What is cholesterol?", "mode": "GENERAL", "language": "en"}, format="json")
    assert g.data["mode"] == "GENERAL" and g.data["cited_documents"] == [] and "Lipid" not in g.data["answer"]
    # History: list with mode and record title; messages carry readable citations.
    convs = pc.get("/api/v1/ai/conversations/").data
    convs = convs.get("results", convs) if isinstance(convs, dict) else convs
    by_id = {c["id"]: c for c in convs}
    assert by_id[conv_id]["mode"] == "DOCUMENT" and by_id[conv_id]["document_title"] == "Lipid Profile"
    assert by_id[conv_id]["title"] == "Explain: Lipid Profile" and by_id[conv_id]["messages_count"] == 4
    msgs = pc.get(f"/api/v1/ai/conversations/{conv_id}/messages/").data["messages"]
    assert msgs[1]["citations"][0]["document_title"] == "Lipid Profile"
    # Someone else's record cannot be explained; family conversations are listed under that profile.
    other_doc = MedicalDocument(patient=make_patient().patient_profile, title="Not yours", document_type="OTHER",
                                document_date=timezone.localdate())
    other_doc.file.save("x.pdf", ContentFile(b"%PDF-1.4\n%%EOF\n"), save=True)
    assert pc.post("/api/v1/ai/ask/", {"question": "Explain", "document_id": str(other_doc.id)}, format="json").status_code == 404
    child = FamilyMember.objects.create(primary_account=pp, full_name="Kid", relationship="CHILD")
    k = pc.post("/api/v1/ai/ask/", {"question": "How is her sugar?", "family_member_id": str(child.id), "language": "en"}, format="json")
    assert k.status_code == 200
    kid_list = pc.get(f"/api/v1/ai/conversations/?family_member_id={child.id}").data
    kid_list = kid_list.get("results", kid_list) if isinstance(kid_list, dict) else kid_list
    assert [c["id"] for c in kid_list] == [k.data["conversation_id"]]
    assert k.data["conversation_id"] not in {c["id"] for c in (lambda d: d.get("results", d) if isinstance(d, dict) else d)(pc.get("/api/v1/ai/conversations/").data)}


def test_sharing_history_shows_status_records_and_who_viewed_what():
    from django.core.files.base import ContentFile
    from apps.documents.models import MedicalDocument
    patient, doctor = make_patient(), make_doctor()
    doc = MedicalDocument(patient=patient.patient_profile, title="CBC report", document_type="LAB_REPORT",
                          document_date=timezone.localdate(), processing_status="COMPLETED")
    doc.file.save("cbc.pdf", ContentFile(b"%PDF-1.4\n%%EOF\n"), save=True)
    pc, data, _scan = _share_and_scan(patient, doctor, {"all_documents": False, "specific_document_ids": [str(doc.id)],
                                                       "vitals_90d": False, "active_medications": True})
    auth(APIClient(), doctor).get(f"/api/v1/documents/{doc.id}/")
    shares = pc.get("/api/v1/sharing/sessions/").data
    shares = shares.get("results", shares) if isinstance(shares, dict) else shares
    s = shares[0]
    assert s["status"] == "ACTIVE" and s["doctor_name"] == doctor.full_name
    assert [d["title"] for d in s["shared_documents"]] == ["CBC report"]
    logs = s["audit_logs"]
    assert logs and all("ip_address" not in l and "user_agent" not in l for l in logs)
    assert any(d["title"] == "CBC report" for l in logs for d in l["accessed_documents"])
    pc.post(f"/api/v1/sharing/{s['id']}/revoke/")
    s2 = pc.get(f"/api/v1/sharing/sessions/{s['id']}/").data
    assert s2["status"] == "REVOKED" and s2["revoked_at"]


def test_patient_edits_own_health_profile_but_not_identity():
    patient = make_patient()
    c = auth(APIClient(), patient)
    r = c.patch("/api/v1/auth/profile/", {"full_name": "  Rahim A. Ahmed ", "blood_group": "B+", "height_cm": 168.5,
                                          "known_allergies": "Penicillin", "emergency_contact_phone": "01711000000",
                                          "date_of_birth": "1981-05-02"}, format="json")
    assert r.status_code == 200, r.content
    hp = r.data["data"]["health_profile"]
    assert r.data["data"]["full_name"] == "Rahim A. Ahmed" and hp["blood_group"] == "B+" and hp["height_cm"] == 168.5
    assert hp["emergency_contact_phone"] == "+8801711000000" and hp["known_allergies"] == "Penicillin"
    bad = c.patch("/api/v1/auth/profile/", {"date_of_birth": "2999-01-01", "emergency_contact_phone": "123"}, format="json")
    assert bad.status_code == 400 and {"date_of_birth", "emergency_contact_phone"} <= set(bad.data["errors"])
    for field in ("email", "phone_number", "role"):
        assert c.patch("/api/v1/auth/profile/", {field: "x"}, format="json").status_code == 403
    # Staff cannot rename themselves here (names appear on prescriptions).
    assert auth(APIClient(), make_doctor()).patch("/api/v1/auth/profile/", {"full_name": "Dr Other"}, format="json").status_code == 403


def test_medicine_supply_is_untracked_until_the_patient_enters_it():
    patient = make_patient()
    pc = auth(APIClient(), patient)
    med = Medication.objects.create(patient=patient.patient_profile, name="Amlo", strength="5 mg", dosage_pattern="1+0+1",
                                    start_date=timezone.localdate(), review_status="CONFIRMED")
    MedicationReminder.objects.create(medication=med, reminder_time=time(8, 0))
    MedicationReminder.objects.create(medication=med, reminder_time=time(20, 0))
    d = pc.get(f"/api/v1/medications/{med.id}/").data
    d = d.get("data", d)
    assert d["supply_tracked"] is False and d["refill_days_remaining"] is None and d["refill_alert"] is False
    r = pc.post(f"/api/v1/medications/{med.id}/supply/", {"doses_on_hand": 9}, format="json")
    assert r.status_code == 200 and r.data["data"]["supply_tracked"] and r.data["data"]["refill_days_remaining"] == 4
    assert r.data["data"]["refill_alert"] is True and r.data["data"]["refill_runs_out_on"]
    r = pc.post(f"/api/v1/medications/{med.id}/supply/", {"add_doses": 30}, format="json")
    assert r.data["data"]["refill_remaining_doses"] == 39 and r.data["data"]["refill_alert"] is False
    assert pc.post(f"/api/v1/medications/{med.id}/supply/", {"doses_on_hand": -1}, format="json").status_code == 400
    r = pc.post(f"/api/v1/medications/{med.id}/supply/", {"doses_on_hand": None}, format="json")
    assert r.data["data"]["supply_tracked"] is False


def test_heart_rate_entry_and_notes_on_bp_and_weight():
    patient = make_patient()
    pc = auth(APIClient(), patient)
    now = timezone.now().isoformat()
    r = pc.post("/api/v1/health-logs/pulse/", {"pulse_bpm": 112, "at_rest": True, "notes": "after stairs?", "recorded_at": now}, format="json")
    assert r.status_code == 201, r.content
    body = r.data.get("data", r.data)
    assert body["assessment"]["status"] == "HIGH"
    assert pc.post("/api/v1/health-logs/pulse/", {"pulse_bpm": 400}, format="json").status_code == 400
    lst = pc.get("/api/v1/health-logs/pulse/").data
    lst = lst.get("results", lst.get("data", lst)) if isinstance(lst, dict) else lst
    assert len(lst) == 1
    b = pc.post("/api/v1/health-logs/blood-pressure/", {"systolic_mmHg": 128, "diastolic_mmHg": 82, "notes": "left arm", "recorded_at": now}, format="json")
    w = pc.post("/api/v1/health-logs/weight/", {"weight_kg": "70.5", "notes": "after breakfast", "recorded_at": now}, format="json")
    assert b.status_code == 201 and w.status_code == 201
    assert (b.data.get("data", b.data))["notes"] == "left arm" and (w.data.get("data", w.data))["notes"] == "after breakfast"


def test_scan_names_the_family_member_not_the_account_holder():
    from apps.patients.models import FamilyMember
    from datetime import date
    patient, doctor = make_patient(), make_doctor()
    child = FamilyMember.objects.create(primary_account=patient.patient_profile, full_name="Ayesha Kid", relationship="CHILD",
                                        date_of_birth=date(2018, 1, 1), blood_group="O+")
    pc = auth(APIClient(), patient)
    gen = pc.post("/api/v1/sharing/qr/generate/", {"all_documents": True, "vitals_90d": True, "active_medications": True,
                                                   "family_member_id": str(child.id)}, format="json")
    scan = auth(APIClient(), doctor).post("/api/v1/sharing/scan/", {"token": gen.data["data"]["token"]}, format="json").data["data"]
    p = scan["patient"]
    assert p["name"] == "Ayesha Kid" and p["family_member"]["relationship"] == "Child"
    assert p["account_holder_name"] == patient.full_name and p["blood_group"] == "O+" and p["known_allergies"] is None
    assert p["age"] >= 8


def test_assistant_appointments_and_clinic_registry():
    from apps.appointments.models import Appointment
    clinic, doctor = _clinic_with_doctor()
    assistant = make_assistant(clinic)
    ac = auth(APIClient(), assistant)
    patient = make_patient()
    appt = Appointment.objects.create(patient=patient.patient_profile, doctor=doctor.doctor_profile, clinic=clinic,
                                      scheduled_date=timezone.localdate())
    other_clinic, other_doc = _clinic_with_doctor()
    Appointment.objects.create(patient=make_patient().patient_profile, doctor=other_doc.doctor_profile, clinic=other_clinic,
                               scheduled_date=timezone.localdate())
    rows = ac.get("/api/v1/assistant/queue/appointments/").data["data"]
    assert [r["id"] for r in rows] == [str(appt.id)] and rows[0]["token"] is None and rows[0]["name"] == patient.full_name
    # Check in through assign-token -> the row shows the token.
    r = ac.post("/api/v1/assistant/queue/assign-token/", {"patient_phone": patient.phone_number, "doctor_id": str(doctor.doctor_profile.id),
                                                          "clinic_id": str(clinic.id), "appointment_id": str(appt.id)}, format="json")
    assert r.status_code == 201, r.content
    rows = ac.get("/api/v1/assistant/queue/appointments/").data["data"]
    assert rows[0]["token"]["state"] == "WAITING"
    reg = ac.get("/api/v1/assistant/queue/patients/").data
    assert reg["count"] == 1 and reg["data"][0]["name"] == patient.full_name
    assert ac.get("/api/v1/assistant/queue/patients/?q=zzzz").data["count"] == 0
    assert ac.get(f"/api/v1/assistant/queue/patients/?q={patient.phone_number[-6:]}").data["count"] == 1
    # Desk label is editable by the assistant.
    r = ac.patch("/api/v1/auth/profile/", {"desk_serial": "Front desk 2"}, format="json")
    assert r.status_code == 200 and r.data["data"]["desk_serial"] == "Front desk 2"
    assert ac.patch("/api/v1/auth/profile/", {"desk_serial": ""}, format="json").status_code == 400


def test_doctor_registry_only_lists_their_patients_and_history():
    from apps.prescriptions.models import Prescription
    patient, doctor, stranger = make_patient(), make_doctor(), make_patient()
    dc = auth(APIClient(), doctor)
    assert dc.get("/api/v1/doctor/patients/").data["count"] == 0
    _share_and_scan(patient, doctor)
    reg = dc.get("/api/v1/doctor/patients/").data["data"]
    assert [r["name"] for r in reg] == [patient.full_name] and reg[0]["sharing_now"] is True
    assert dc.get("/api/v1/doctor/patients/?filter=seen").data["count"] == 0
    Prescription.objects.create(patient=patient.patient_profile, doctor=doctor.doctor_profile, diagnosis="HTN",
                                chief_complaints="", follow_up_date=timezone.localdate() + timedelta(days=10))
    h = dc.get(f"/api/v1/doctor/patients/{patient.patient_profile.id}/history/").data["data"]
    assert h["prescriptions"][0]["diagnosis"] == "HTN" and h["next_follow_up"] and h["sharing_now"]
    assert dc.get(f"/api/v1/doctor/patients/{stranger.patient_profile.id}/history/").status_code == 404
    assert auth(APIClient(), make_doctor(verified=False)).get("/api/v1/doctor/patients/").status_code == 403


def test_no_duplicate_booking_for_same_person_doctor_and_day():
    clinic, doctor = _clinic_with_doctor()
    pc = auth(APIClient(), make_patient())
    body = {"doctor": str(doctor.doctor_profile.id), "clinic": str(clinic.id),
            "scheduled_date": (timezone.localdate() + timedelta(days=2)).isoformat(), "slot_time": "18:00"}
    assert pc.post("/api/v1/appointments/", body, format="json").status_code == 201
    r = pc.post("/api/v1/appointments/", dict(body, slot_time="19:00"), format="json")
    assert r.status_code == 400 and "scheduled_date" in r.data.get("errors", r.data)


def test_token_message_preview_and_resend():
    from apps.appointments.models import QueueEntry
    from django.core import mail
    clinic, doctor = _clinic_with_doctor()
    ac = auth(APIClient(), make_assistant(clinic))
    patient = make_patient()  # has an email
    r = ac.post("/api/v1/assistant/queue/assign-token/", {"patient_phone": patient.phone_number, "doctor_id": str(doctor.doctor_profile.id),
                                                          "clinic_id": str(clinic.id)}, format="json")
    entry_id = r.data["data"]["id"]
    assert QueueEntry.objects.get(id=entry_id).notification_status == "SUBMITTED"
    m = ac.get(f"/api/v1/assistant/queue/{entry_id}/message/").data["data"]
    assert m["status"] == "SUBMITTED" and m["has_email"] and r.data["data"]["token_display"] in m["body"]
    mail.outbox.clear()
    r2 = ac.post(f"/api/v1/assistant/queue/{entry_id}/message/")
    assert r2.status_code == 200 and len(mail.outbox) == 1
    other = auth(APIClient(), make_assistant(make_clinic()))
    assert other.get(f"/api/v1/assistant/queue/{entry_id}/message/").status_code == 404


def test_data_export_zip_has_own_data_only():
    import io
    import json
    import zipfile
    from django.core.files.base import ContentFile
    from apps.documents.models import MedicalDocument
    patient, stranger = make_patient(), make_patient()
    BloodGlucoseLog.objects.create(patient=patient.patient_profile, glucose_value_mmol=Decimal("6.1"), recorded_at=timezone.now())
    BloodGlucoseLog.objects.create(patient=stranger.patient_profile, glucose_value_mmol=Decimal("9.9"), recorded_at=timezone.now())
    doc = MedicalDocument(patient=patient.patient_profile, title="CBC", document_type="LAB_REPORT", document_date=timezone.localdate())
    doc.file.save("cbc.pdf", ContentFile(b"%PDF-1.4 my file"), save=True)
    r = auth(APIClient(), patient).get("/api/v1/auth/export/")
    assert r.status_code == 200 and r["Content-Type"] == "application/zip" and r["Cache-Control"] == "no-store"
    z = zipfile.ZipFile(io.BytesIO(r.content))
    names = z.namelist()
    assert "README.txt" in names and "data.json" in names and any(n.startswith("documents/") for n in names)
    data = json.loads(z.read("data.json"))
    assert [str(g["glucose_value_mmol"]) for g in data["readings"]["blood_glucose"]] in (["6.1"], ["6.10"])
    assert "password" not in json.dumps(data["account"])
    assert auth(APIClient(), make_doctor()).get("/api/v1/auth/export/").status_code == 403


def test_report_share_link_lifecycle():
    from django.core.files.base import ContentFile
    from apps.reports.models import MonthlyHealthReport
    patient = make_patient()
    rep = MonthlyHealthReport.objects.create(patient=patient.patient_profile, report_year=2026, report_month=11, report_title="November 2026")
    rep.pdf_file.save("nov.pdf", ContentFile(b"%PDF-1.4 report"), save=True)
    pc = auth(APIClient(), patient)
    assert pc.post(f"/api/v1/reports/{rep.id}/share-links/", {"expires_in_days": 30}, format="json").status_code == 400
    r = pc.post(f"/api/v1/reports/{rep.id}/share-links/", {"expires_in_days": 3}, format="json")
    assert r.status_code == 201, r.content
    path, link_id = r.data["data"]["path"], r.data["data"]["id"]
    anon = APIClient()
    v = anon.get(path)
    assert v.status_code == 200 and v["Content-Type"] == "application/pdf" and v["X-Robots-Tag"].startswith("noindex")
    assert anon.get(path[:-5] + "zzzz/").status_code == 404
    assert auth(APIClient(), make_patient()).get(f"/api/v1/reports/{rep.id}/share-links/").status_code == 404
    links = pc.get(f"/api/v1/reports/{rep.id}/share-links/").data["data"]
    assert links[0]["view_count"] == 1 and links[0]["status"] == "ACTIVE"
    pc.post(f"/api/v1/reports/share-links/{link_id}/revoke/")
    assert anon.get(path).status_code == 404


def test_doctor_built_report_only_with_active_pass():
    patient, doctor = make_patient(), make_doctor()
    BloodGlucoseLog.objects.create(patient=patient.patient_profile, glucose_value_mmol=Decimal("6.4"), recorded_at=timezone.now())
    url = f"/api/v1/doctor/patients/{patient.patient_profile.id}/report/"
    dc = auth(APIClient(), doctor)
    assert dc.post(url, {}, format="json").status_code == 403
    _share_and_scan(patient, doctor)
    r = dc.post(url, {"start_date": (timezone.localdate() - timedelta(days=30)).isoformat(), "end_date": timezone.localdate().isoformat()}, format="json")
    assert r.status_code == 200 and r["Content-Type"] == "application/pdf" and r.content[:4] == b"%PDF"
    assert dc.post(url, {"start_date": "2020-01-01", "end_date": timezone.localdate().isoformat()}, format="json").status_code == 400
    from apps.sharing.models import ShareAuditLog
    assert ShareAuditLog.objects.filter(action_summary__startswith="Built a patient report").exists()


def test_lab_order_attach_review_cycle():
    from django.core.files.base import ContentFile
    from apps.documents.models import MedicalDocument
    from apps.notifications.models import Notification
    patient, doctor, other_doctor = make_patient(), make_doctor(), make_doctor()
    dc = auth(APIClient(), doctor)
    pid = str(patient.patient_profile.id)
    assert dc.post("/api/v1/doctor/lab-orders/", {"patient": pid, "tests": "Lipid profile"}, format="json").status_code == 403
    _share_and_scan(patient, doctor, {"all_documents": False, "specific_document_ids": [], "vitals_90d": True, "active_medications": False})
    r = dc.post("/api/v1/doctor/lab-orders/", {"patient": pid, "tests": "Lipid profile\nHbA1c", "notes": "fasting"}, format="json")
    assert r.status_code == 201 and r.data["data"]["tests"] == ["Lipid profile", "HbA1c"]
    oid = r.data["data"]["id"]
    assert Notification.objects.filter(user=patient, kind="LAB_ORDER").exists()
    doc = MedicalDocument(patient=patient.patient_profile, title="Lipid report", document_type="LAB_REPORT", document_date=timezone.localdate(),
                          processing_status="COMPLETED")
    doc.file.save("lipid.pdf", ContentFile(b"%PDF-1.4"), save=True)
    # Not shared with the pass, so the doctor cannot open it yet...
    assert dc.get(f"/api/v1/documents/{doc.id}/").status_code == 404
    pc = auth(APIClient(), patient)
    assert [o["id"] for o in pc.get("/api/v1/lab-orders/").data["data"]] == [oid]
    a = pc.post(f"/api/v1/lab-orders/{oid}/attach/", {"document_id": str(doc.id)}, format="json")
    assert a.status_code == 200 and a.data["data"]["status"] == "RESULT_LINKED"
    assert Notification.objects.filter(user=doctor, kind="LAB_RESULT").exists()
    # ...attaching it shares it with the ordering doctor only.
    assert dc.get(f"/api/v1/documents/{doc.id}/").status_code == 200
    assert auth(APIClient(), other_doctor).get(f"/api/v1/documents/{doc.id}/").status_code == 404
    new = dc.get("/api/v1/doctor/lab-orders/?status=new").data["data"]
    assert [o["id"] for o in new] == [oid]
    detail = dc.get(f"/api/v1/doctor/lab-orders/{oid}/").data["data"]
    assert detail["result"]["title"] == "Lipid report" and detail["result"]["file_url"]
    rv = dc.post(f"/api/v1/doctor/lab-orders/{oid}/review/", {"note": "Looks fine"}, format="json")
    assert rv.data["data"]["status"] == "REVIEWED" and Notification.objects.filter(user=patient, kind="LAB_REVIEWED").exists()
    assert pc.post(f"/api/v1/lab-orders/{oid}/detach/").status_code == 409
