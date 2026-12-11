"""
Account deletion (T10.100): confirm by emailed code, 14-day lock that a sign-in cancels, then a purge
that removes the patient's own data and keeps doctor-created records de-identified.
"""
import re
from datetime import timedelta
from decimal import Decimal

import pytest
from django.core import mail
from django.core.files.base import ContentFile
from django.core.management import call_command
from django.utils import timezone
from rest_framework.test import APIClient
from rest_framework_simplejwt.tokens import RefreshToken

from apps.accounts.deletion import DELETED_NAME, GRACE_DAYS, purge_due_accounts
from apps.accounts.models import User
from tests.qa.qa_common import auth, make_clinic, make_doctor
from tests.qa.qa_common import make_patient as _make_patient

pytestmark = pytest.mark.django_db


def make_patient(**kw):
    # Emails and notices follow the saved language (T10.26); these tests read the English text.
    user = _make_patient(**kw)
    user.preferred_language = 'en'
    user.save(update_fields=['preferred_language'])
    return user


def _code_from_last_mail():
    return re.search(r"\b(\d{6})\b", mail.outbox[-1].body).group(1)


def _request_deletion(patient):
    client = auth(APIClient(), patient)
    assert client.post("/api/v1/auth/delete-account/code/").status_code == 200
    code = _code_from_last_mail()
    r = client.post("/api/v1/auth/delete-account/", {"otp_code": code}, format="json")
    assert r.status_code == 200, r.content
    return r


def _sign_in(patient):
    from apps.accounts.models import OTPToken
    OTPToken.all_objects.all().delete()  # no resend cooldown between sign-ins in one test
    c = APIClient()
    assert c.post("/api/v1/auth/otp/request/", {"email": patient.email}, format="json").status_code == 200
    return c.post("/api/v1/auth/otp/verify/", {"email": patient.email, "otp_code": _code_from_last_mail()}, format="json")


def test_only_patients_and_a_valid_code_can_request_deletion():
    assert auth(APIClient(), make_doctor()).post("/api/v1/auth/delete-account/code/").status_code == 403
    patient = make_patient()
    client = auth(APIClient(), patient)
    assert client.post("/api/v1/auth/delete-account/code/").status_code == 200
    assert "delete your MediVault account" in mail.outbox[-1].body
    code = _code_from_last_mail()
    wrong = "000000" if code != "000000" else "111111"
    assert client.post("/api/v1/auth/delete-account/", {"otp_code": wrong}, format="json").status_code == 400
    patient.refresh_from_db()
    assert patient.deletion_requested_at is None


def test_a_sign_in_code_cannot_confirm_deletion():
    patient = make_patient()
    c = APIClient()
    c.post("/api/v1/auth/otp/request/", {"email": patient.email}, format="json")
    login_code = _code_from_last_mail()
    r = auth(APIClient(), patient).post("/api/v1/auth/delete-account/", {"otp_code": login_code}, format="json")
    assert r.status_code == 400


def test_request_locks_the_account_and_ends_passes_and_sessions():
    from apps.sharing.models import ConsultationShare
    patient, doctor = make_patient(), make_doctor()
    pc = auth(APIClient(), patient)
    pc.post("/api/v1/sharing/qr/generate/", {"all_documents": True, "vitals_90d": True}, format="json")
    refresh = RefreshToken.for_user(patient)
    r = _request_deletion(patient)
    due = r.data["data"]["deletion_due_at"]
    assert r.data["data"]["grace_days"] == GRACE_DAYS and due
    assert "will be deleted on" in mail.outbox[-1].body

    patient.refresh_from_db()
    assert patient.deletion_requested_at and patient.is_active and not patient.deleted_at
    assert not ConsultationShare.objects.filter(patient=patient.patient_profile, is_active=True).exists()
    # Old access tokens stop working, refresh tokens are blacklisted, the password login refuses.
    assert pc.get("/api/v1/auth/profile/").status_code == 401
    assert APIClient().post("/api/v1/auth/refresh/", {"refresh": str(refresh)}, format="json").status_code == 401
    patient.set_password("x-Pass-12345")
    patient.save()
    login = APIClient().post("/api/v1/auth/login/", {"phone_number": patient.phone_number, "password": "x-Pass-12345"}, format="json")
    assert login.status_code == 401
    del doctor


def test_signing_in_with_a_code_cancels_the_deletion():
    from apps.notifications.models import Notification
    patient = make_patient()
    _request_deletion(patient)
    r = _sign_in(patient)
    assert r.status_code == 200 and r.data["deletion_cancelled"] is True
    patient.refresh_from_db()
    assert patient.deletion_requested_at is None
    assert Notification.objects.filter(user=patient, kind="ACCOUNT_DELETION").exists()
    assert auth(APIClient(), patient).get("/api/v1/auth/profile/").status_code == 200
    # An ordinary sign-in says nothing was cancelled.
    assert _sign_in(patient).data["deletion_cancelled"] is False


def test_purge_after_grace_removes_own_data_and_keeps_doctor_records_deidentified(settings):
    from apps.appointments.models import QueueEntry
    from apps.documents.models import MedicalDocument
    from apps.health_logs.models import BloodGlucoseLog
    from apps.medications.models import Medication
    from apps.notifications.models import Notification
    from apps.patients.models import FamilyMember
    from apps.prescriptions.models import LabOrder, Prescription
    from apps.sharing.models import ShareAuditLog

    patient, doctor, other = make_patient(name="Rina Akter"), make_doctor(), make_patient()
    p = patient.patient_profile
    clinic = make_clinic()
    member = FamilyMember.objects.create(primary_account=p, full_name="Tuhin", relationship="CHILD")
    BloodGlucoseLog.objects.create(patient=p, glucose_value_mmol=Decimal("6.1"), recorded_at=timezone.now())
    BloodGlucoseLog.objects.create(patient=other.patient_profile, glucose_value_mmol=Decimal("7.0"), recorded_at=timezone.now())
    doc = MedicalDocument(patient=p, title="CBC", document_type="LAB_REPORT", document_date=timezone.localdate())
    doc.file.save("cbc.pdf", ContentFile(b"%PDF-1.4 my file"), save=True)
    doc_path = doc.file.path
    rx = Prescription.objects.create(doctor=doctor.doctor_profile, patient=p, chief_complaints="Cough", diagnosis="URTI")
    rx.pdf_file.save("rx.pdf", ContentFile(b"%PDF-1.4 rx with name"), save=True)
    rx_path = rx.pdf_file.path
    order = LabOrder.objects.create(doctor=doctor.doctor_profile, patient=p, family_member=member, tests="CBC", result_document=doc)
    token = QueueEntry.objects.create(clinic=clinic, doctor=doctor.doctor_profile, patient=p, token_number=1,
                                      token_display="A-001", queue_date=timezone.localdate())
    pc = auth(APIClient(), patient)
    gen = pc.post("/api/v1/sharing/qr/generate/", {"all_documents": True, "vitals_90d": True}, format="json")
    auth(APIClient(), doctor).post("/api/v1/sharing/scan/", {"token": gen.data["data"]["token"]}, format="json")
    assert ShareAuditLog.objects.filter(share__patient=p).exists()
    phone, email = patient.phone_number, patient.email

    _request_deletion(patient)
    # Not yet: the grace period has not ended.
    assert purge_due_accounts() == 0
    User.objects.filter(id=patient.id).update(deletion_requested_at=timezone.now() - timedelta(days=GRACE_DAYS, minutes=1))
    call_command("purge_deleted_accounts", "--dry-run")
    assert User.objects.get(id=patient.id).deleted_at is None
    assert purge_due_accounts() == 1
    assert purge_due_accounts() == 0  # once only

    patient.refresh_from_db()
    assert patient.deleted_at and not patient.is_active and patient.full_name == DELETED_NAME
    assert patient.email is None and patient.phone_number.startswith("deleted-") and not patient.has_usable_password()
    # The patient's own data is gone, files included; another patient's is untouched.
    assert not BloodGlucoseLog.objects.filter(patient=p).exists()
    assert BloodGlucoseLog.objects.filter(patient=other.patient_profile).exists()
    assert not MedicalDocument.objects.filter(patient=p).exists()
    assert not Medication.objects.filter(patient=p).exists()
    assert not Notification.objects.filter(user=patient).exists()
    import os
    assert not os.path.exists(doc_path) and not os.path.exists(rx_path)
    # Doctor-created records stay, de-identified.
    rx.refresh_from_db()
    order.refresh_from_db()
    assert not rx.pdf_file and rx.diagnosis == "URTI" and rx.patient.user.full_name == DELETED_NAME
    assert order.result_document is None and order.family_member.full_name == "Deleted family member"
    assert QueueEntry.objects.filter(id=token.id).exists()
    assert ShareAuditLog.objects.filter(share__patient=p).exists()
    p.refresh_from_db()
    assert p.date_of_birth is None and p.emergency_contact_phone is None
    # The phone number and email are free for a new account; the old one cannot sign in.
    r = APIClient().post("/api/v1/auth/otp/request/", {"email": email}, format="json")
    assert r.status_code == 404
    assert not User.objects.filter(phone_number=phone).exists()


def test_scheduled_jobs_skip_accounts_awaiting_deletion():
    from datetime import time as dtime
    from unittest import mock
    from apps.medications.models import MedicationReminder
    from apps.medications.tasks import dispatch_scheduled_medication_reminders
    patient = make_patient()
    med = patient.patient_profile.medications.create(name="Metformin", strength="500 mg", dosage_pattern="1+0+1",
                                                    is_active=True, start_date=timezone.localdate())
    now = timezone.localtime()
    MedicationReminder.objects.create(medication=med, reminder_time=dtime(now.hour, now.minute), is_enabled=True)
    _request_deletion(patient)
    with mock.patch("apps.notifications.services.MessagingService.send_medication_reminder", return_value=True) as sent:
        dispatch_scheduled_medication_reminders()
    assert not sent.called
