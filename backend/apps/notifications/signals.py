"""
Turn domain events into in-app notifications for the patient they concern (design P32).
Each receiver fires only on creation (or a real status change) and never raises.
"""
from django.db.models.signals import post_save, pre_save
from django.dispatch import receiver

from apps.common.i18n import in_language_of, msg, tr

from .inbox import notify
from .models import Notification as N

# Notices are written in the recipient's saved language (in_language_of), not the language of the
# request that caused them. Text for a family member is a separate sentence, not an English fragment
# glued on, so Bangla can keep its own word order.

ALERT_TEXT = {
    'HYPOGLYCEMIA': msg('Low blood glucose'),
    'HYPERGLYCEMIA': msg('Very high blood glucose'),
    'HYPERTENSIVE_CRISIS': msg('Blood pressure in the crisis range'),
}


def _member(obj):
    fm = getattr(obj, 'family_member', None)
    return fm.full_name if fm else None


@receiver(post_save, sender='health_logs.DangerAlert')
def on_danger_alert(sender, instance, created, **kwargs):
    if not created:
        return
    user = instance.patient.user
    with in_language_of(user):
        what, member = tr(ALERT_TEXT.get(instance.alert_type, msg('Danger alert'))), _member(instance)
        title = (tr("{0} for {1}: {2}", what, member, instance.trigger_value) if member
                 else tr("{0}: {1}", what, instance.trigger_value))
        notify(user, N.Kind.DANGER_ALERT, title,
               tr("If you feel severely unwell, call 999. Open the alert to see what to do."), '/patient/alerts')


@receiver(post_save, sender='prescriptions.Prescription')
def on_prescription(sender, instance, created, **kwargs):
    if not created:
        return
    user, member, doctor = instance.patient.user, _member(instance), instance.doctor.user.full_name
    with in_language_of(user):
        title = (tr("New prescription for {0} from {1}", member, doctor) if member
                 else tr("New prescription from {0}", doctor))
        notify(user, N.Kind.PRESCRIPTION, title,
               tr("Review the new medicines. Reminders start only after you confirm them."), '/patient/medications')


@receiver(post_save, sender='appointments.QueueEntry')
def on_queue_token(sender, instance, created, **kwargs):
    if not created:
        return
    user, member = instance.patient.user, _member(instance)
    with in_language_of(user):
        title = (tr("Serial token {0} for {1}", instance.token_display, member) if member
                 else tr("Serial token {0}", instance.token_display))
        notify(user, N.Kind.QUEUE_TOKEN, title,
               tr("{0} at {1}.", instance.doctor.user.full_name, instance.clinic.name), '/patient')


@receiver(post_save, sender='sharing.ShareAuditLog')
def on_records_opened(sender, instance, created, **kwargs):
    # Transparency (PRD QR-7): tell the patient when a doctor opens what they shared.
    if created and instance.action_summary == "Authorized consultation access via QR scan":
        user = instance.share.patient.user
        with in_language_of(user):
            notify(user, N.Kind.RECORDS_OPENED,
                   tr("{0} opened your shared records", instance.doctor.user.full_name),
                   tr("Access ends when the pass expires. You can revoke it any time under More > Sharing history."),
                   '/patient/sharing')


@receiver(pre_save, sender='documents.MedicalDocument')
def _remember_status(sender, instance, **kwargs):
    if instance.pk:
        instance._previous_status = (
            sender.objects.filter(pk=instance.pk).values_list('processing_status', flat=True).first()
        )


@receiver(post_save, sender='documents.MedicalDocument')
def on_document_status(sender, instance, created, **kwargs):
    previous = getattr(instance, '_previous_status', None)
    status = instance.processing_status
    if created or previous == status:
        return
    if status not in ('COMPLETED', 'FAILED'):
        return
    user, member = instance.patient.user, _member(instance)
    with in_language_of(user):
        title = instance.title or tr('Your document')
        if status == 'COMPLETED':
            heading = (tr("{0} for {1} is ready to review", title, member) if member
                       else tr("{0} is ready to review", title))
            notify(user, N.Kind.DOCUMENT_READY, heading,
                   tr("Check the extracted details against the original and confirm them."), '/patient/records')
        else:
            heading = (tr("{0} for {1} could not be read", title, member) if member
                       else tr("{0} could not be read", title))
            notify(user, N.Kind.DOCUMENT_FAILED, heading,
                   instance.error_message or tr("Try a clearer photo or scan, then retry."), '/patient/records')
