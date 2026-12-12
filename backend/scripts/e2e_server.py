"""Throwaway MediVault backend for the browser tests in frontend/e2e (Playwright starts it).

    E2E_DATA_DIR=<folder> E2E_API_PORT=8100 python backend/scripts/e2e_server.py

Safety:
- Everything it writes lives in E2E_DATA_DIR: a fresh SQLite database, media files and the RAG
  cache. That folder is wiped on every start, so it must be a dedicated folder whose name ends in
  ".data" (frontend/e2e/.data). It never touches backend/db.sqlite3, backend/media or backend/data.
- AI and OCR keys are blanked (offline fallbacks only); email goes to Django's in-memory outbox,
  so no real message is ever sent. Celery runs inline and channels use an in-memory layer.
- Every login code it issues is appended to <E2E_DATA_DIR>/otp_log.txt so the tests can sign in.

Never run this against real data. It is not imported by the application.
"""
import os
import pathlib
import shutil
import sys
from datetime import time, timedelta
from decimal import Decimal

BACKEND = pathlib.Path(__file__).resolve().parents[1]

raw_dir = os.environ.get("E2E_DATA_DIR", "")
if not raw_dir:
    sys.exit("E2E_DATA_DIR is not set (Playwright sets it to frontend/e2e/.data).")
DATA = pathlib.Path(raw_dir).resolve()
if not DATA.name.endswith(".data"):
    sys.exit(f"Refusing to use {DATA}: the test data folder must be a dedicated '*.data' folder.")
MARKER = DATA / ".medivault-e2e"
if DATA.exists():
    if any(DATA.iterdir()) and not MARKER.exists():
        sys.exit(f"Refusing to wipe {DATA}: it was not created by this script.")
    shutil.rmtree(DATA)
(DATA / "media").mkdir(parents=True)
(DATA / "data").mkdir()
MARKER.write_text("Created by backend/scripts/e2e_server.py; deleted on every test run.\n", encoding="utf-8")
PORT = int(os.environ.get("E2E_API_PORT", "8100"))

os.environ.update({
    "DJANGO_SETTINGS_MODULE": "config.settings.development",
    "DATABASE_URL": "sqlite:///" + (DATA / "e2e.sqlite3").as_posix(),
    "OPENAI_API_KEY": "", "GOOGLE_API_KEY": "", "GOOGLE_APPLICATION_CREDENTIALS": "",
    "SMS_API_KEY": "", "CHROMA_HOST": "127.0.0.1", "CHROMA_PORT": "1",
    "MESSAGING_BACKEND": "email",
    "EMAIL_BACKEND": "django.core.mail.backends.locmem.EmailBackend",
    "REDIS_URL": "redis://127.0.0.1:1/0", "CELERY_BROKER_URL": "redis://127.0.0.1:1/1",
})
sys.path.insert(0, str(BACKEND))
os.chdir(BACKEND)

import django  # noqa: E402
from django.conf import settings  # noqa: E402

django.setup()
db_name = pathlib.Path(str(settings.DATABASES["default"]["NAME"])).resolve()
if db_name.parent != DATA:
    sys.exit(f"Refusing to start: the database resolved to {db_name}, not inside {DATA}.")
settings.MEDIA_ROOT = str(DATA / "media")
settings.BASE_DIR = DATA
settings.EMAIL_BACKEND = "django.core.mail.backends.locmem.EmailBackend"
settings.CELERY_TASK_ALWAYS_EAGER = True
settings.CELERY_TASK_EAGER_PROPAGATES = True
settings.CHANNEL_LAYERS = {"default": {"BACKEND": "channels.layers.InMemoryChannelLayer"}}
for key in ("OPENAI_API_KEY", "GOOGLE_API_KEY"):
    setattr(settings, key, "")
from config.celery import app as celery_app  # noqa: E402

celery_app.conf.task_always_eager = True
celery_app.conf.task_eager_propagates = True

from apps.accounts.services.otp_service import OTPService  # noqa: E402

_generate = OTPService.generate_otp.__func__


def _generate_and_log(cls, identifier, secondary_identifier=None, enforce_cooldown=False):
    code = _generate(cls, identifier, secondary_identifier, enforce_cooldown)
    with open(DATA / "otp_log.txt", "a", encoding="utf-8") as log:
        for ident in (identifier, secondary_identifier):
            if ident:
                log.write(f"{ident.strip().lower()} {code}\n")
    return code


OTPService.generate_otp = classmethod(_generate_and_log)

from django.core.management import call_command  # noqa: E402

call_command("migrate", verbosity=0)


def seed():
    """Accounts and data the browser tests expect (see frontend/e2e/fixtures.ts)."""
    import io

    from django.core.files.base import ContentFile
    from django.utils import timezone
    from PIL import Image, ImageDraw

    from apps.accounts.models import User
    from apps.accounts.terms import CURRENT_TERMS_VERSION
    from apps.clinics.models import Clinic, ClinicAssistantProfile, ClinicDoctorAssociation
    from apps.documents.models import DocumentEntity, MedicalDocument
    from apps.health_logs.models import BloodGlucoseLog, BloodPressureLog, WeightLog
    from apps.medications.models import Medication, MedicationReminder
    from apps.patients.models import FamilyMember

    now = timezone.now()

    def user(phone, name, role, email, language="en"):
        # English accounts: the account's language is adopted at sign-in (T10.26) and the specs read English.
        u = User.objects.create_user(phone_number=phone, full_name=name, role=role, email=email,
                                     is_phone_verified=True, preferred_language=language)
        u.terms_accepted_at, u.terms_version = now, CURRENT_TERMS_VERSION
        u.save(update_fields=["terms_accepted_at", "terms_version"])
        return u

    patient = user("+8801712000045", "Rahim Ahmed", User.Role.PATIENT, "patient@e2e.test")
    user("+8801712000048", "Karim Uddin", User.Role.PATIENT, "login@e2e.test")  # used only by the login test
    user("+8801712000049", "Jamal Hossain", User.Role.PATIENT, "walkin@e2e.test")  # walk-in at the desk
    user("+8801712000050", "Salma Begum", User.Role.PATIENT, "bangla@e2e.test", language="bn")  # language test
    # Account-deletion test. It signs in first with a password, so its later sign-in code is not held up
    # by the 60-second resend wait.
    deleter = user("+8801712000051", "Nasir Uddin", User.Role.PATIENT, "deleter@e2e.test")
    deleter.set_password("e2e-Pass-12345")
    deleter.save(update_fields=["password"])
    doctor = user("+8801712000046", "Dr. Nadia Karim", User.Role.DOCTOR, "doctor@e2e.test")
    dp = doctor.doctor_profile
    dp.bmdc_registration_number = "A-123456"
    dp.is_verified_practitioner = True
    dp.save()
    clinic = Clinic.objects.create(name="Shapla Care Clinic", branch="Dhanmondi", address="Dhaka",
                                   contact_phone="+8801700000001")
    ClinicDoctorAssociation.objects.create(clinic=clinic, doctor=dp, session_days="Sat, Sun, Mon, Tue, Wed, Thu, Fri",
                                           session_start_time=time(0, 0), session_end_time=time(23, 59))
    assistant = user("+8801712000047", "Samira Islam", User.Role.ASSISTANT, "assistant@e2e.test")
    ClinicAssistantProfile.objects.create(user=assistant, clinic=clinic, desk_serial="Desk-1", is_active=True)

    pp = patient.patient_profile
    FamilyMember.objects.create(primary_account=pp, full_name="Ayesha Ahmed", relationship="CHILD")
    for i, (value, kind) in enumerate([(6.1, "FASTING"), (8.4, "POST_MEAL"), (7.2, "FASTING"), (5.9, "FASTING")]):
        BloodGlucoseLog.objects.create(patient=pp, glucose_value_mmol=Decimal(str(value)), reading_type=kind,
                                       recorded_at=now - timedelta(days=i + 1, hours=2))
    for i, (sys_, dia) in enumerate([(128, 82), (135, 88), (124, 80)]):
        BloodPressureLog.objects.create(patient=pp, systolic_mmHg=sys_, diastolic_mmHg=dia, pulse_bpm=76,
                                        recorded_at=now - timedelta(days=i * 2 + 1, hours=1))
    WeightLog.objects.create(patient=pp, weight_kg=Decimal("72.5"), recorded_at=now - timedelta(days=3))
    metformin = Medication.objects.create(patient=pp, name="Metformin", generic_name="Metformin HCl", strength="500 mg",
                                          dosage_pattern="1+0+1", start_date=now.date() - timedelta(days=30),
                                          review_status="CONFIRMED")
    MedicationReminder.objects.create(medication=metformin, reminder_time=time(8, 0), label="Morning Dose")
    MedicationReminder.objects.create(medication=metformin, reminder_time=time(21, 0), label="Night Dose")

    # A processed lab report (OCR is offline in tests, so its values are created directly).
    img = Image.new("RGB", (900, 400), "white")
    draw = ImageDraw.Draw(img)
    for i, line in enumerate(["SHAPLA CARE CLINIC - LIPID PROFILE", "Total cholesterol  5.4 mmol/L",
                              "LDL cholesterol  3.1 mmol/L   (< 3.4)"]):
        draw.text((40, 40 + i * 60), line, fill="black")
    buf = io.BytesIO()
    img.save(buf, "PNG")
    doc = MedicalDocument(patient=pp, title="Lipid Profile", document_type="LAB_REPORT",
                          document_date=now.date() - timedelta(days=20), document_date_source="EXTRACTED",
                          issuing_clinic_name="Shapla Care Clinic", processing_status="COMPLETED",
                          raw_ocr_text="Total cholesterol 5.4 mmol/L\nLDL cholesterol 3.1 mmol/L (< 3.4)")
    doc.file.save("lipid.png", ContentFile(buf.getvalue()), save=True)
    DocumentEntity.objects.create(document=doc, entity_type="LAB_TEST", entity_name="Total cholesterol", entity_value="5.4",
                                  unit="mmol/L", reference_range="", confidence_score=0.62, provenance="OCR_EXTRACTED",
                                  raw_snippet="Total cholesterol 5.4 mmol/L")
    DocumentEntity.objects.create(document=doc, entity_type="LAB_TEST", entity_name="LDL cholesterol", entity_value="3.1",
                                  unit="mmol/L", reference_range="< 3.4", confidence_score=0.95, provenance="OCR_EXTRACTED",
                                  raw_snippet="LDL cholesterol 3.1 mmol/L (< 3.4)")
    DocumentEntity.objects.create(document=doc, entity_type="LAB_TEST", entity_name="Cholesterol, HDL", entity_value="1.1",
                                  unit="mmol/L", reference_range="> 1.0", confidence_score=0.9, provenance="OCR_EXTRACTED")
    # An earlier report from another lab, for the compare page (T10.101): one plain change, a different
    # reference range, HDL in another unit and named differently, and a test only this report has.
    older = MedicalDocument(patient=pp, title="Lipid Profile", document_type="LAB_REPORT",
                            document_date=now.date() - timedelta(days=110), document_date_source="EXTRACTED",
                            issuing_clinic_name="Popular Diagnostic", processing_status="COMPLETED",
                            raw_ocr_text="Total cholesterol 5.7 mmol/L")
    older.file.save("lipid-old.png", ContentFile(buf.getvalue()), save=True)
    for name, value, unit, ref in [("Total Cholesterol", "5.7", "mmol/L", ""), ("LDL cholesterol", "3.6", "mmol/L", "< 3.0"),
                                   ("HDL cholesterol", "42", "mg/dL", "> 40"), ("Triglycerides", "1.9", "mmol/L", "< 1.7")]:
        DocumentEntity.objects.create(document=older, entity_type="LAB_TEST", entity_name=name, entity_value=value,
                                      unit=unit, reference_range=ref, confidence_score=0.95, provenance="OCR_EXTRACTED")
    print(f"e2e seed ready; clinic {clinic.id}", flush=True)


seed()
print(f"e2e backend on http://127.0.0.1:{PORT} with data in {DATA}", flush=True)
call_command("runserver", f"127.0.0.1:{PORT}", "--noreload")
