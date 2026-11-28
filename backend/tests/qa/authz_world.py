"""
Shared fixture world + request helpers for the MediVault authorization QA suite.
Nothing here touches the repository: DB is the pytest test DB, MEDIA_ROOT/BASE_DIR are
redirected by qa_isolation, API keys are forced blank.
"""
import json
import os
import traceback
import uuid
from decimal import Decimal
from datetime import time, timedelta
from pathlib import Path

from django.conf import settings
from django.core.cache import cache
from django.core.files.base import ContentFile
from django.utils import timezone
from rest_framework.test import APIClient
from rest_framework_simplejwt.tokens import RefreshToken



class W:  # simple attribute bag
    pass


def _user(role, name, phone, email=None, **kw):
    from apps.accounts.models import User
    return User.objects.create(
        phone_number=phone, email=email, full_name=name, role=role,
        is_phone_verified=True, is_active=True, **kw)


def build_world():
    from apps.accounts.models import User
    from apps.patients.models import FamilyMember
    from apps.clinics.models import Clinic, ClinicAssistantProfile, ClinicDoctorAssociation
    from apps.health_logs.models import (BloodGlucoseLog, BloodPressureLog, WeightLog,
                                         SymptomNote, DangerAlert)
    from apps.medications.models import Medication, MedicationReminder
    from apps.documents.models import MedicalDocument, DocumentEntity
    from apps.prescriptions.models import Prescription, PrescriptionMedication
    from apps.appointments.models import Appointment, QueueEntry, PreAppointmentSummary
    from apps.ai_services.models import AIConversation, AIMessage
    from apps.reports.models import MonthlyHealthReport
    from apps.sharing.services.qr_service import QRSharingService

    w = W()
    now = timezone.now()
    today = timezone.localdate()

    w.C1 = Clinic.objects.create(name="QA Clinic One", branch="C1", address="a", contact_phone="+8801700000001")
    w.C2 = Clinic.objects.create(name="QA Clinic Two", branch="C2", address="b", contact_phone="+8801700000002")

    # ---- patients
    w.u_P1 = _user(User.Role.PATIENT, "QAP1 Zebulon Marker", "+8801711000001", "qa.p1@example.test")
    w.u_P2 = _user(User.Role.PATIENT, "QAP2 Yolanda Marker", "+8801711000002", "qa.p2@example.test")
    w.P1 = w.u_P1.patient_profile
    w.P2 = w.u_P2.patient_profile
    w.P1.known_allergies = "P1ALLERGY-penicillin"; w.P1.blood_group = "AB-"; w.P1.save()
    w.P2.known_allergies = "P2ALLERGY-sulfa"; w.P2.save()

    # ---- doctors
    w.u_D1 = _user(User.Role.DOCTOR, "QAD1 Doctor Shared", "+8801711000011", "qa.d1@example.test")
    w.u_D2 = _user(User.Role.DOCTOR, "QAD2 Doctor NoShare", "+8801711000012", "qa.d2@example.test")
    w.u_DU = _user(User.Role.DOCTOR, "QADU Doctor Unverified", "+8801711000013", "qa.du@example.test")
    for u, v in ((w.u_D1, True), (w.u_D2, True), (w.u_DU, False)):
        dp = u.doctor_profile
        dp.is_verified_practitioner = v
        dp.save()
    w.D1, w.D2, w.DU = w.u_D1.doctor_profile, w.u_D2.doctor_profile, w.u_DU.doctor_profile
    ClinicDoctorAssociation.objects.create(clinic=w.C1, doctor=w.D1, chamber_number="1", session_days="Sat",
                                           session_start_time=time(9), session_end_time=time(17))
    ClinicDoctorAssociation.objects.create(clinic=w.C2, doctor=w.D2, chamber_number="2", session_days="Sat",
                                           session_start_time=time(9), session_end_time=time(17))
    ClinicDoctorAssociation.objects.create(clinic=w.C1, doctor=w.DU, chamber_number="3", session_days="Sat",
                                           session_start_time=time(9), session_end_time=time(17))

    # ---- assistants + staff
    w.u_A1 = _user(User.Role.ASSISTANT, "QAA1 Assistant C1", "+8801711000021", "qa.a1@example.test")
    w.u_A2 = _user(User.Role.ASSISTANT, "QAA2 Assistant C2", "+8801711000022", "qa.a2@example.test")
    ClinicAssistantProfile.objects.create(user=w.u_A1, clinic=w.C1, desk_serial="D1", is_active=True)
    ClinicAssistantProfile.objects.create(user=w.u_A2, clinic=w.C2, desk_serial="D2", is_active=True)
    w.u_STAFF = _user(User.Role.ADMIN, "QA Staff Admin", "+8801711000031", "qa.staff@example.test", is_staff=True)

    # ---- per-patient clinical data
    def clinical(pp, tag):
        d = W()
        d.fam = FamilyMember.objects.create(primary_account=pp, full_name=f"{tag}FAMILY Kid", relationship="CHILD")
        d.glucose = BloodGlucoseLog.objects.create(patient=pp, glucose_value_mmol=Decimal("9.9"), recorded_at=now,
                                                   notes=f"{tag}GLUCOSE-note")
        d.bp = BloodPressureLog.objects.create(patient=pp, systolic_mmHg=151, diastolic_mmHg=97, pulse_bpm=88,
                                               recorded_at=now)
        d.weight = WeightLog.objects.create(patient=pp, weight_kg=Decimal("81.3"), recorded_at=now)
        d.symptom = SymptomNote.objects.create(patient=pp, symptom_tags=f"{tag}SYMPTOM-vertigo", recorded_at=now)
        d.alert = DangerAlert.objects.create(patient=pp, alert_type="HYPOGLYCEMIA", trigger_value=f"{tag}ALERT-2.1",
                                             instruction_text=f"{tag}ALERT-instr")
        d.med = Medication.objects.create(patient=pp, name=f"{tag}MEDWarfex", generic_name="warfarin",
                                          strength="5mg", dosage_pattern="1+0+0", start_date=today,
                                          refill_remaining_doses=30)
        d.reminder = MedicationReminder.objects.create(medication=d.med, reminder_time=time(8), label=f"{tag}REMINDER")
        d.doc = MedicalDocument.objects.create(patient=pp, title=f"{tag}DOC-Lipid", document_type="LAB_REPORT",
                                               file=f"patient_documents/qa_{tag}.pdf", document_date=today,
                                               processing_status="COMPLETED", user_confirmed=False,
                                               raw_ocr_text=f"{tag}OCRTEXT")
        d.entity = DocumentEntity.objects.create(document=d.doc, entity_type="LAB_TEST",
                                                 entity_name=f"{tag}ENTITY-LDL", entity_value="190", unit="mg/dL")
        return d

    w.p1 = clinical(w.P1, "P1")
    w.p2 = clinical(w.P2, "P2")

    # prescriptions (authored by D1 for P1, by D2 for P2) -- created directly, no sync
    w.p1.rx = Prescription.objects.create(doctor=w.D1, patient=w.P1, clinic=w.C1,
                                          chief_complaints="P1RX-chestpain", diagnosis="P1RX-DIAG")
    PrescriptionMedication.objects.create(prescription=w.p1.rx, brand_name="P1RXMED", strength="1mg", frequency="1+0+1")
    w.p2.rx = Prescription.objects.create(doctor=w.D2, patient=w.P2, clinic=w.C2,
                                          chief_complaints="P2RX-cough", diagnosis="P2RX-DIAG")

    # appointments: P1's appointment is with the UNVERIFIED doctor DU at C1 (tests doctor-of-record access)
    w.p1.appt = Appointment.objects.create(patient=w.P1, doctor=w.DU, clinic=w.C1, scheduled_date=today)
    PreAppointmentSummary.objects.create(appointment=w.p1.appt, primary_concern="P1INTAKE-concern",
                                         reported_symptoms="P1INTAKE-symptoms", ai_synthesized_brief="P1INTAKE-brief")
    w.p2.appt = Appointment.objects.create(patient=w.P2, doctor=w.D2, clinic=w.C2, scheduled_date=today)

    # AI conversation
    w.p1.conv = AIConversation.objects.create(patient=w.P1, title="P1AICHAT-title")
    AIMessage.objects.create(conversation=w.p1.conv, sender="USER", content="P1AIMSG-content")
    w.p2.conv = AIConversation.objects.create(patient=w.P2, title="P2AICHAT-title")

    # monthly report with a real (temp) PDF
    w.p1.report = MonthlyHealthReport.objects.create(patient=w.P1, report_year=2026, report_month=10,
                                                     report_title="P1REPORT-title",
                                                     ai_summary_narrative="P1REPORT-narrative")
    w.p1.report.pdf_file.save("qa_p1_report.pdf", ContentFile(b"%PDF-1.4 P1REPORTPDF"), save=True)
    w.p2.report = MonthlyHealthReport.objects.create(patient=w.P2, report_year=2026, report_month=10,
                                                     report_title="P2REPORT-title")

    # consultation shares
    r1 = QRSharingService.generate_qr_share(w.P1, scope={"all_documents": True, "vitals_90d": True,
                                                         "active_medications": True})
    w.p1_token = r1["token"]
    from apps.sharing.models import ConsultationShare
    w.p1.share = ConsultationShare.objects.get(id=r1["share_id"])
    w.p1.share.doctor = w.D1
    w.p1.share.save()
    r2 = QRSharingService.generate_qr_share(w.P2)
    w.p2_token = r2["token"]
    w.p2.share = ConsultationShare.objects.get(id=r2["share_id"])  # unclaimed

    # queue entries
    w.qe_p1_c1 = QueueEntry.objects.create(clinic=w.C1, doctor=w.D1, patient=w.P1, token_number=1, queue_date=today)
    w.qe_p1_c2 = QueueEntry.objects.create(clinic=w.C2, doctor=w.D2, patient=w.P1, token_number=1, queue_date=today)
    w.qe_p2_c1 = QueueEntry.objects.create(clinic=w.C1, doctor=w.D1, patient=w.P2, token_number=2, queue_date=today)

    # P1 marker strings: any of these in a response body = P1 data present
    w.P1_CLINICAL = ["P1ALLERGY", "P1GLUCOSE", "P1SYMPTOM", "P1ALERT", "P1MEDWarfex", "P1REMINDER", "P1DOC-",
                     "P1OCRTEXT", "P1ENTITY", "P1RX-", "P1RXMED", "P1INTAKE", "P1AICHAT", "P1AIMSG", "P1REPORT",
                     "P1FAMILY", str(w.p1.glucose.id), str(w.p1.bp.id), str(w.p1.weight.id), str(w.p1.alert.id),
                     str(w.p1.med.id), str(w.p1.doc.id), str(w.p1.rx.id), str(w.p1.appt.id), str(w.p1.conv.id),
                     str(w.p1.report.id), str(w.p1.share.id)]
    w.P1_IDENTITY = ["QAP1 Zebulon", "+8801711000001", "qa.p1@example.test"]
    return w


ACTORS = ["anon", "P1", "P2", "D1", "D1_EXP", "D1_REV", "D2", "DU", "A1", "A2", "STAFF"]


def client_for(w, actor):
    """Return an APIClient for actor; D1_EXP / D1_REV mutate P1's share first."""
    c = APIClient()
    if actor == "anon":
        return c
    if actor == "D1_EXP":
        w.p1.share.expires_at = timezone.now() - timedelta(minutes=1); w.p1.share.save()
        user = w.u_D1
    elif actor == "D1_REV":
        w.p1.share.is_active = False; w.p1.share.save()
        user = w.u_D1
    else:
        user = getattr(w, "u_" + actor)
    c.credentials(HTTP_AUTHORIZATION=f"Bearer {RefreshToken.for_user(user).access_token}")
    return c


def call(client, method, url, data=None, **extra):
    """Send a request; never raises. Returns (status, body_text, content_type, exc_text)."""
    try:
        m = method.lower()
        fn = getattr(client, m)
        if m == "get":
            resp = fn(url, data or {}, **extra)
        elif m == "delete":
            resp = fn(url, **extra)
        else:
            resp = fn(url, data if data is not None else {}, format="json", **extra)
        if getattr(resp, "streaming", False):
            body = b"".join(resp.streaming_content).decode("latin-1")
        else:
            body = resp.content.decode("utf-8", "replace")
        return resp.status_code, body, resp.get("Content-Type", ""), None
    except Exception as e:  # unhandled server exception == 500 in production
        tb = traceback.format_exc()
        lines = [l for l in tb.strip().splitlines()]
        return 500, "", "", f"{type(e).__name__}: {e} | " + " / ".join(lines[-6:])


def write_results(name, rows):
    """Dump the raw request/response matrix only when QA_RESULTS_DIR is set (never into the repo by default)."""
    out_dir = os.environ.get("QA_RESULTS_DIR")
    if not out_dir:
        return
    p = Path(out_dir) / f"results_{name}.json"
    p.write_text(json.dumps(rows, indent=1, default=str), encoding="utf-8")
