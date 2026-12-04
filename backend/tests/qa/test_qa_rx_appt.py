import contextlib
import os, sys
from datetime import timedelta
from unittest import mock
import pytest
from django.core import mail
from django.utils import timezone
from rest_framework.test import APIClient

from tests.qa.qa_common import *  # noqa
from apps.prescriptions.models import Prescription
from apps.medications.models import Medication, MedicationReminder
from apps.appointments.models import FollowUpReminder, Appointment
from apps.doctors.models import DoctorProfile
from apps.prescriptions.tasks import dispatch_scheduled_follow_up_reminders

pytestmark = pytest.mark.django_db
RX = "/api/v1/prescriptions/"
BMDC_PATCH = contextlib.nullcontext()  # DoctorProfile.bmdc_number now exists; no shim needed


@pytest.fixture
def w():
    p = make_patient(name="Rahim")
    d = make_doctor(name="Nadia")
    c = make_clinic()
    # Booking requires the doctor to hold a chamber at the clinic.
    from apps.clinics.models import ClinicDoctorAssociation
    ClinicDoctorAssociation.objects.create(clinic=c, doctor=d.doctor_profile, session_days="Sat",
                                           session_start_time="17:00", session_end_time="21:00")
    # Prescribing requires an active consultation share from the patient (as after a QR scan).
    from apps.sharing.models import ConsultationShare
    ConsultationShare.objects.create(
        patient=p.patient_profile, doctor=d.doctor_profile, token_hash=f"qa-rx-{p.id}",
        expires_at=timezone.now() + timedelta(minutes=30),
    )
    return dict(p=p, d=d, c=c, pc=auth(APIClient(), p), dc=auth(APIClient(), d))


def payload(w, meds=None, **kw):
    body = {"patient": str(w["p"].patient_profile.id), "clinic": str(w["c"].id), "chief_complaints": "Polyuria",
            "diagnosis": "T2DM", "follow_up_date": str(timezone.localdate() + timedelta(days=90)),
            "follow_up_notes": "Review after 3 months",
            "medications": meds or [{"brand_name": "Metfo", "generic_name": "metformin", "strength": "500mg", "frequency": "1+1+1", "duration_days": 30}]}
    body.update(kw)
    return body


def _post(client, url, body):
    try:
        r = client.post(url, body, format="json")
        return r.status_code, r
    except Exception as exc:
        return f"500 {type(exc).__name__}: {exc}", None


def test_create_prescription_unpatched(w):
    st, r = _post(w["dc"], RX, payload(w))
    rows = Prescription.objects.count()
    assert st == 201, f"create -> {st}; prescriptions persisted={rows}"


def test_patient_lists_prescriptions(w):
    with BMDC_PATCH:
        _post(w["dc"], RX, payload(w))
    r = w["pc"].get(RX)
    items = r.data["results"] if isinstance(r.data, dict) and "results" in r.data else r.data
    assert r.status_code == 200 and items[0].get("doctor_bmdc"), f"list -> {r.status_code}; doctor_bmdc={items[0].get('doctor_bmdc') if items else None!r}"


def test_pdf_endpoint(w):
    with BMDC_PATCH:
        _post(w["dc"], RX, payload(w))
    rx = Prescription.objects.get()
    had_pdf = bool(rx.pdf_file)
    try:
        r = w["pc"].get(f"{RX}{rx.id}/pdf/")
        st = r.status_code
    except Exception as exc:
        st = f"500 {type(exc).__name__}: {exc}"
    assert st == 200, f"/pdf/ -> {st} (pdf generated at create under patch={had_pdf})"


def test_pdf_generated_on_create_unpatched(w):
    _post(w["dc"], RX, payload(w))
    rx = Prescription.objects.get()
    assert rx.pdf_file, "prescription saved without PDF (generation failed silently on create)"


def test_downstream_meds_reminders_followups(w):
    with BMDC_PATCH:
        st, r = _post(w["dc"], RX, payload(w))
    assert st == 201, st
    med = Medication.objects.get(patient=w["p"].patient_profile)
    rems = sorted(str(x.reminder_time) for x in med.reminders.all())
    fus = {f.milestone_stage: (f.due_date - timezone.localdate()).days for f in FollowUpReminder.objects.all()}
    info = {"is_active": med.is_active, "provenance": med.provenance, "reminders": rems, "refill": med.refill_remaining_doses,
            "end_date": med.end_date, "followups_days_from_today": fus, "emails": [m.subject for m in mail.outbox]}
    print("RX_DOWNSTREAM", info)
    problems = []
    if fus.get("TWO_MONTHS_BEFORE") != 75:
        problems.append(f"early milestone at +{fus.get('TWO_MONTHS_BEFORE')} days (expected +75)")
    if fus.get("ONE_WEEK_BEFORE") != 83 or fus.get("DUE_DATE") != 90:
        problems.append(f"week/due milestones {fus}")
    if med.refill_remaining_doses != 90:
        problems.append(f"refill_remaining_doses={med.refill_remaining_doses} for 1+1+1 x 30 days (expected 90)")
    if med.end_date is None:
        problems.append("Medication.end_date not set from duration_days=30")
    if med.is_active and MedicationReminder.objects.filter(medication=med, is_enabled=True).exists():
        problems.append("reminders activated before patient review (§7.4 not_activated -> activated post-review)")
    assert not problems, problems


def test_patient_notified_of_new_prescription(w):
    with BMDC_PATCH:
        _post(w["dc"], RX, payload(w))
    assert len(mail.outbox) >= 1, "no patient notification (email/SMS) on new prescription; only a WebSocket push is attempted"


def test_followup_from_notes_without_date(w):
    """APT-2: 'Review after 3 months' should populate the follow-up target."""
    with BMDC_PATCH:
        st, _ = _post(w["dc"], RX, payload(w, follow_up_date=None))
    rx = Prescription.objects.get()
    assert rx.follow_up_date is not None or FollowUpReminder.objects.exists(), f"notes='{rx.follow_up_notes}' -> follow_up_date={rx.follow_up_date}, reminders={FollowUpReminder.objects.count()}"


def test_check_interactions_known_pair(w):
    r = w["dc"].post(f"{RX}check-interactions/", {"generics": ["Aspirin", "warfarin"]}, format="json")
    assert r.status_code == 200 and r.data["has_contraindicated"] is True


def test_check_interactions_unknown_pair_honest(w):
    """DR-6: no validated DB -> 'Checking unavailable — verify manually', never implicit 'safe'."""
    r = w["dc"].post(f"{RX}check-interactions/", {"generics": ["amlodipine", "simvastatin"]}, format="json")
    text = str(r.data).lower()
    assert "unavailable" in text or "verify manually" in text, f"unknown pair response: {r.data}"


def test_contraindicated_requires_override_and_persists(w):
    meds = [{"brand_name": "Ecosprin", "generic_name": "aspirin", "strength": "75mg", "frequency": "0+1+0", "duration_days": 30},
            {"brand_name": "Warin", "generic_name": "warfarin", "strength": "5mg", "frequency": "0+0+1", "duration_days": 30}]
    with BMDC_PATCH:
        st1, r1 = _post(w["dc"], RX, payload(w, meds=meds))
        st2, r2 = _post(w["dc"], RX, payload(w, meds=meds, clinical_override_notes="INR monitored by haematology"))
    assert st1 == 400
    assert st2 == 201
    rx = Prescription.objects.get()
    stored = any("INR monitored" in str(getattr(rx, f.name, "")) for f in Prescription._meta.fields)
    assert stored, "clinical_override_notes accepted but not persisted anywhere on Prescription"


def test_followup_task_email_wording(w):
    with BMDC_PATCH:
        _post(w["dc"], RX, payload(w, follow_up_date=str(timezone.localdate())))
    mail.outbox.clear()
    n = dispatch_scheduled_follow_up_reminders()
    subjects = [m.subject for m in mail.outbox]
    print("FOLLOWUP_EMAILS", n, ascii(subjects), ascii([m.body[:200] for m in mail.outbox]))
    assert n >= 1 and not any("URGENT" in s or "🚨" in s for s in subjects), subjects


def test_followup_task_idempotent(w):
    with BMDC_PATCH:
        _post(w["dc"], RX, payload(w, follow_up_date=str(timezone.localdate())))
    a = dispatch_scheduled_follow_up_reminders()
    b = dispatch_scheduled_follow_up_reminders()
    assert (a, b) == (1, 0), (a, b)


# ---------------- Appointments & intake ----------------

def test_appointment_and_pre_summary(w):
    body = {"patient": str(w["p"].patient_profile.id), "doctor": str(w["d"].doctor_profile.id), "clinic": str(w["c"].id),
            "scheduled_date": str(timezone.localdate() + timedelta(days=3)), "slot_time": "18:30"}
    r = w["pc"].post("/api/v1/appointments/", body, format="json")
    assert r.status_code == 201, r.content
    aid = r.data["id"]
    assert w["pc"].get(f"/api/v1/appointments/{aid}/pre-summary/").status_code == 404
    r2 = w["pc"].post(f"/api/v1/appointments/{aid}/pre-summary/", {"primary_concern": "High sugar", "reported_symptoms": "Thirst"}, format="json")
    assert r2.status_code == 201
    r3 = w["pc"].post(f"/api/v1/appointments/{aid}/pre-summary/", {"primary_concern": "High sugar again", "reported_symptoms": "Thirst"}, format="json")
    assert r3.status_code == 201
    r4 = w["pc"].get(f"/api/v1/appointments/{aid}/pre-summary/")
    brief = r4.data["data"]["ai_synthesized_brief"]
    print("BRIEF", brief[:300])
    assert r4.data["data"]["primary_concern"] == "High sugar again"
    # APT-5: the brief must say where it came from. AI output carries "AI-Generated Clinical
    # Synthesis"; without an API key the template fallback must not pretend to be AI.
    assert brief.startswith(("AI-Generated Clinical Synthesis", "Automated Intake Summary")), "APT-5 provenance label missing"
    assert "not AI-generated" in brief  # tests run with blank API keys


def test_appointment_pre_summary_short_inputs(w):
    a = Appointment.objects.create(patient=w["p"].patient_profile, doctor=w["d"].doctor_profile, clinic=w["c"], scheduled_date=timezone.localdate())
    r = w["pc"].post(f"/api/v1/appointments/{a.id}/pre-summary/", {"primary_concern": "ab"}, format="json")
    assert r.status_code == 400


def test_pdf_endpoint_unpatched(w):
    _post(w["dc"], RX, payload(w))
    rx = Prescription.objects.get()
    try:
        r = w["pc"].get(f"{RX}{rx.id}/pdf/")
        st = r.status_code
    except Exception as exc:
        st = f"500 {type(exc).__name__}: {exc}"
    assert st == 200, f"/pdf/ -> {st}"
