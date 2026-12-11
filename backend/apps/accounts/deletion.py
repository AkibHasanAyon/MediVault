"""
Account deletion (T10.100, design P34).

A patient asks for deletion from the Privacy page and confirms it with a code sent to their email.
The account is then locked: every sign-in is revoked, QR passes end, reminders stop. Signing in again
with an emailed code within GRACE_DAYS cancels the deletion. After that, `purge_account` runs (daily
task `apps.accounts.tasks.purge_due_account_deletions`, or `manage.py purge_deleted_accounts`).

What the purge does (decided 2026-12-11; the lawyer may tighten it — see the Terms):
  * Deleted: readings, symptoms, danger alerts, personal alert ranges, medicines and dose log,
    records and their files (and search-index entries), appointments and pre-visit answers,
    follow-up reminders, monthly reports and their PDFs and share links, Ask AI conversations,
    notifications, sign-in codes and sessions.
  * Kept, de-identified: what doctors and clinics created — signed prescriptions (their PDF, which
    prints the patient's name, is deleted), lab orders, queue tokens, QR passes and the doctor access
    log. They stay in the doctor's history under "Deleted account". The user row, the health profile
    and family profiles are kept only as anonymous anchors for those records: name, phone, email,
    date of birth, allergies and contact details are wiped.
"""
import logging
import uuid
from datetime import timedelta

from django.db import transaction
from django.utils import timezone

logger = logging.getLogger('medivault.accounts')

GRACE_DAYS = 14
DELETED_NAME = 'Deleted account'
DELETED_MEMBER_NAME = 'Deleted family member'


def deletion_due_at(user):
    return user.deletion_requested_at + timedelta(days=GRACE_DAYS) if user.deletion_requested_at else None


def is_pending_deletion(user) -> bool:
    return bool(user and getattr(user, 'deletion_requested_at', None) and not getattr(user, 'deleted_at', None))


def _end_sessions(user):
    """Blacklist every refresh token of the user, so no device stays signed in."""
    try:
        from rest_framework_simplejwt.token_blacklist.models import BlacklistedToken, OutstandingToken
    except Exception:  # blacklist app not installed
        return
    for tok in OutstandingToken.objects.filter(user=user):
        BlacklistedToken.objects.get_or_create(token=tok)


def _end_shares(patient, now):
    from apps.sharing.models import ConsultationShare
    ConsultationShare.all_objects.filter(patient=patient, is_active=True).update(is_active=False, revoked_at=now)


@transaction.atomic
def request_deletion(user):
    """Lock the account and schedule the purge. Returns the date it will happen."""
    now = timezone.now()
    user.deletion_requested_at = now
    user.save(update_fields=['deletion_requested_at'])
    _end_shares(user.patient_profile, now)
    _end_sessions(user)
    logger.info("Account deletion requested for user %s (due %s)", user.id, deletion_due_at(user))
    return deletion_due_at(user)


def cancel_deletion(user) -> bool:
    """Called when the person signs in again during the grace period. True if a deletion was cancelled."""
    if not is_pending_deletion(user):
        return False
    user.deletion_requested_at = None
    user.save(update_fields=['deletion_requested_at'])
    logger.info("Account deletion cancelled by sign-in for user %s", user.id)
    return True


def _all(model):
    """Every row, including ones the patient already soft-deleted (`objects` hides those and only
    soft-deletes); deleting through it removes them for real, with Django's cascades."""
    return getattr(model, 'all_objects', model.objects)


def _delete_files(objs, field):
    for obj in objs:
        f = getattr(obj, field, None)
        if f and f.name:
            try:
                f.storage.delete(f.name)
            except Exception:
                logger.warning("Could not delete stored file %s", f.name)


@transaction.atomic
def purge_account(user):
    """Remove the patient's own data and de-identify what is kept. Safe to run twice."""
    from apps.ai_services.models import AIConversation
    from apps.appointments.models import Appointment, FollowUpReminder
    from apps.documents.models import MedicalDocument
    from apps.health_logs.models import (AlertRangeOverride, BloodGlucoseLog, BloodPressureLog, DangerAlert,
                                         PulseLog, SymptomNote, WeightLog)
    from apps.medications.models import Medication
    from apps.notifications.models import Notification
    from apps.prescriptions.models import Prescription
    from apps.reports.models import MonthlyHealthReport
    from apps.accounts.models import OTPToken
    from apps.patients.models import FamilyMember

    if user.deleted_at:
        return False
    now = timezone.now()
    p = user.patient_profile

    # The patient's own data.
    for model in (BloodGlucoseLog, BloodPressureLog, WeightLog, PulseLog, SymptomNote, DangerAlert,
                  AlertRangeOverride, Medication, FollowUpReminder, Appointment, AIConversation):
        _all(model).filter(patient=p).delete()

    docs = list(_all(MedicalDocument).filter(patient=p))
    _delete_files(docs, 'file')
    doc_ids = [str(d.id) for d in docs]
    _all(MedicalDocument).filter(patient=p).delete()
    if doc_ids:
        transaction.on_commit(lambda: _drop_from_search_index(doc_ids))

    reports = list(_all(MonthlyHealthReport).filter(patient=p))
    _delete_files(reports, 'pdf_file')
    _all(MonthlyHealthReport).filter(patient=p).delete()

    # Kept for doctors, but the prescription PDF prints the patient's name and details.
    rx = list(_all(Prescription).filter(patient=p).exclude(pdf_file='').exclude(pdf_file__isnull=True))
    _delete_files(rx, 'pdf_file')
    _all(Prescription).filter(id__in=[r.id for r in rx]).update(pdf_file=None)

    _all(Notification).filter(user=user).delete()
    idents = [i.strip().lower() for i in (user.email, user.phone_number) if i]
    _all(OTPToken).filter(identifier__in=idents + [f"delete-account:{i}" for i in idents]).delete()
    _end_shares(p, now)
    _end_sessions(user)

    # De-identify the anchors that the kept records point to.
    for fm in _all(FamilyMember).filter(primary_account=p):
        fm.full_name, fm.date_of_birth, fm.known_allergies = DELETED_MEMBER_NAME, None, ''
        fm.save(update_fields=['full_name', 'date_of_birth', 'known_allergies'])
    p.date_of_birth, p.height_cm, p.emergency_contact_phone, p.known_allergies = None, None, None, ''
    p.save(update_fields=['date_of_birth', 'height_cm', 'emergency_contact_phone', 'known_allergies'])

    user.full_name = DELETED_NAME
    user.phone_number = f"deleted-{uuid.uuid4().hex[:12]}"  # unique; frees the number for a new account
    user.email = None
    user.is_active = False
    user.is_phone_verified = user.is_email_verified = False
    user.set_unusable_password()
    user.deleted_at = now
    user.save()
    logger.info("Account %s purged (requested %s)", user.id, user.deletion_requested_at)
    return True


def _drop_from_search_index(doc_ids):
    try:
        from apps.ai_services.rag_retriever import RAGRetriever
        retriever = RAGRetriever()
        for doc_id in doc_ids:
            retriever.remove_document(doc_id)
    except Exception:
        logger.exception("Could not remove purged documents from the search index")


def due_for_purge(now=None):
    from apps.accounts.models import User
    now = now or timezone.now()
    return User.objects.filter(deleted_at__isnull=True, deletion_requested_at__isnull=False,
                               deletion_requested_at__lte=now - timedelta(days=GRACE_DAYS))


def purge_due_accounts(now=None) -> int:
    count = 0
    for user in due_for_purge(now):
        try:
            if purge_account(user):
                count += 1
        except Exception:
            logger.exception("Purging account %s failed; it will be retried on the next run", user.id)
    return count
