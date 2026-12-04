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
    r = c.post("/api/v1/auth/register/", {"phone_number": "01788000001", "full_name": "No Consent", "role": "PATIENT"}, format="json")
    assert r.status_code == 400 and "accept_terms" in r.data["errors"]
    r = c.post("/api/v1/auth/register/", {"phone_number": "01788000002", "full_name": "Fine", "role": "PATIENT",
                                          "accept_terms": True}, format="json")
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
