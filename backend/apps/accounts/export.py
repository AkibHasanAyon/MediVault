"""
Private data export (T10.71, design P34): everything MediVault holds about a patient account and its
family profiles, as one ZIP — a machine-readable data.json, the original uploaded files, monthly
report PDFs and a README. Only the requesting account's own data is included.
"""
import io
import json
import os
import re
import zipfile

from django.core.serializers.json import DjangoJSONEncoder
from django.utils import timezone

SKIP_FIELDS = {'password', 'token_hash', 'code_hash', 'salt', 'chroma_vector_id'}


def _rows(qs, extra=None):
    """Plain dicts of a queryset's concrete fields (foreign keys as ids)."""
    out = []
    for obj in qs:
        row = {}
        for f in obj._meta.concrete_fields:
            if f.name in SKIP_FIELDS:
                continue
            value = getattr(obj, f.attname)
            if hasattr(value, 'name') and f.get_internal_type() == 'FileField':
                value = value.name or None
            row[f.name] = value
        if extra:
            row.update(extra(obj))
        out.append(row)
    return out


def _safe(name):
    return re.sub(r'[^A-Za-z0-9._-]+', '_', name or 'file').strip('_')[:60] or 'file'


README = """MediVault data export
=====================

Exported: {when}
Account: {name} ({phone})

data.json      Everything MediVault stores for this account and its family profiles, as JSON.
               Dates and times are ISO 8601 (Asia/Dhaka). Each record's "family_member" field is
               empty for the account holder, or the id of one of the family profiles listed.
documents/     The original files you uploaded (prescriptions, reports, scans).
reports/       Monthly health report PDFs.

Values in "extracted_entities" were read from your documents by OCR/AI; those marked
PATIENT_CONFIRMED were checked by you. Nothing here is a clinical diagnosis.
Keep this file private: it contains your health information.
"""


def build_export(user) -> bytes:
    from apps.patients.models import FamilyMember
    from apps.health_logs.models import BloodGlucoseLog, BloodPressureLog, WeightLog, PulseLog, SymptomNote, DangerAlert, AlertRangeOverride
    from apps.medications.models import Medication, MedicationReminder, MedicationAdherence
    from apps.documents.models import MedicalDocument, DocumentEntity
    from apps.prescriptions.models import Prescription, PrescriptionMedication, LabOrder
    from apps.appointments.models import Appointment, QueueEntry, PreAppointmentSummary
    from apps.reports.models import MonthlyHealthReport
    from apps.sharing.models import ConsultationShare, ShareAuditLog
    from apps.ai_services.models import AIConversation, AIMessage
    from apps.notifications.models import Notification

    p = user.patient_profile
    docs = MedicalDocument.objects.filter(patient=p).order_by('document_date')
    reports = MonthlyHealthReport.objects.filter(patient=p)
    doc_files, report_files = {}, {}
    for d in docs:
        if d.file:
            ext = os.path.splitext(d.file.name)[1] or '.bin'
            doc_files[d.id] = f"documents/{d.document_date}_{_safe(d.title)}_{str(d.id)[:8]}{ext}"
    for r in reports:
        if getattr(r, 'pdf_file', None):
            report_files[r.id] = f"reports/{r.report_year}-{r.report_month:02d}_{str(r.id)[:8]}.pdf"

    data = {
        "exported_at": timezone.now(),
        "format": "medivault-export/1",
        "account": {
            "full_name": user.full_name, "phone_number": user.phone_number, "email": user.email,
            "role": user.role, "preferred_language": user.preferred_language,
            "terms_version": user.terms_version, "terms_accepted_at": user.terms_accepted_at,
            "account_created": getattr(user, 'created_at', None) or getattr(user, 'date_joined', None),
        },
        "health_profile": _rows([p])[0],
        "family_members": _rows(FamilyMember.objects.filter(primary_account=p)),
        "readings": {
            "blood_glucose": _rows(BloodGlucoseLog.objects.filter(patient=p)),
            "blood_pressure": _rows(BloodPressureLog.objects.filter(patient=p)),
            "weight": _rows(WeightLog.objects.filter(patient=p)),
            "heart_rate": _rows(PulseLog.objects.filter(patient=p)),
            "symptoms": _rows(SymptomNote.objects.filter(patient=p)),
        },
        "danger_alerts": _rows(DangerAlert.objects.filter(patient=p)),
        "alert_range_history": _rows(AlertRangeOverride.objects.filter(patient=p)),
        "medications": _rows(Medication.objects.filter(patient=p), lambda m: {
            "reminders": _rows(MedicationReminder.objects.filter(medication=m)),
        }),
        "dose_log": _rows(MedicationAdherence.objects.filter(medication__patient=p)),
        "documents": _rows(docs, lambda d: {
            "file_in_export": doc_files.get(d.id),
            "extracted_entities": _rows(DocumentEntity.objects.filter(document=d)),
        }),
        "prescriptions": _rows(Prescription.objects.filter(patient=p), lambda r: {
            "doctor_name": r.doctor.user.full_name,
            "medicines": _rows(PrescriptionMedication.objects.filter(prescription=r)),
        }),
        "lab_orders": _rows(LabOrder.objects.filter(patient=p), lambda o: {"doctor_name": o.doctor.user.full_name}),
        "appointments": _rows(Appointment.objects.filter(patient=p), lambda a: {
            "doctor_name": a.doctor.user.full_name, "clinic_name": a.clinic.name,
            "pre_visit_answers": _rows(PreAppointmentSummary.objects.filter(appointment=a)),
        }),
        "queue_tokens": _rows(QueueEntry.objects.filter(patient=p)),
        "monthly_reports": _rows(reports, lambda r: {"pdf_in_export": report_files.get(r.id)}),
        "sharing": {
            "passes": _rows(ConsultationShare.objects.filter(patient=p)),
            "access_log": _rows(ShareAuditLog.objects.filter(share__patient=p), lambda l: {"doctor_name": l.doctor.user.full_name}),
        },
        "ai_conversations": _rows(AIConversation.objects.filter(patient=p), lambda c: {
            "messages": _rows(AIMessage.objects.filter(conversation=c)),
        }),
        "notifications": _rows(Notification.objects.filter(user=user)),
    }

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, 'w', zipfile.ZIP_DEFLATED) as z:
        z.writestr('README.txt', README.format(when=timezone.localtime().strftime('%d %b %Y %H:%M'),
                                              name=user.full_name, phone=user.phone_number))
        z.writestr('data.json', json.dumps(data, cls=DjangoJSONEncoder, ensure_ascii=False, indent=2))
        for d in docs:
            if d.id in doc_files:
                try:
                    with d.file.open('rb') as fh:
                        z.writestr(doc_files[d.id], fh.read())
                except Exception:
                    z.writestr(doc_files[d.id] + '.missing.txt', 'The original file could not be read from storage.')
        for r in reports:
            if r.id in report_files:
                try:
                    with r.pdf_file.open('rb') as fh:
                        z.writestr(report_files[r.id], fh.read())
                except Exception:
                    pass
    return buf.getvalue()
