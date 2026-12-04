"""
Turn domain events into in-app notifications for the patient they concern (design P32).
Each receiver fires only on creation (or a real status change) and never raises.
"""
from django.db.models.signals import post_save, pre_save
from django.dispatch import receiver

from .inbox import notify
from .models import Notification as N

ALERT_TEXT = {
    'HYPOGLYCEMIA': 'Low blood glucose',
    'HYPERGLYCEMIA': 'Very high blood glucose',
    'HYPERTENSIVE_CRISIS': 'Blood pressure in the crisis range',
}


def _who(obj):
    fm = getattr(obj, 'family_member', None)
    return f" for {fm.full_name}" if fm else ""


@receiver(post_save, sender='health_logs.DangerAlert')
def on_danger_alert(sender, instance, created, **kwargs):
    if created:
        notify(instance.patient.user, N.Kind.DANGER_ALERT,
               f"{ALERT_TEXT.get(instance.alert_type, 'Danger alert')}{_who(instance)}: {instance.trigger_value}",
               "If you feel severely unwell, call 999. Open the alert to see what to do.", '/patient/alerts')


@receiver(post_save, sender='prescriptions.Prescription')
def on_prescription(sender, instance, created, **kwargs):
    if created:
        notify(instance.patient.user, N.Kind.PRESCRIPTION,
               f"New prescription{_who(instance)} from {instance.doctor.user.full_name}",
               "Review the new medicines. Reminders start only after you confirm them.", '/patient/medications')


@receiver(post_save, sender='appointments.QueueEntry')
def on_queue_token(sender, instance, created, **kwargs):
    if created:
        notify(instance.patient.user, N.Kind.QUEUE_TOKEN,
               f"Serial token {instance.token_display}{_who(instance)}",
               f"{instance.doctor.user.full_name} at {instance.clinic.name}.", '/patient')


@receiver(post_save, sender='sharing.ShareAuditLog')
def on_records_opened(sender, instance, created, **kwargs):
    # Transparency (PRD QR-7): tell the patient when a doctor opens what they shared.
    if created and instance.action_summary == "Authorized consultation access via QR scan":
        notify(instance.share.patient.user, N.Kind.RECORDS_OPENED,
               f"{instance.doctor.user.full_name} opened your shared records",
               "Access ends when the pass expires. You can revoke it any time under More > Sharing history.",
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
    title = instance.title or 'Your document'
    if status == 'COMPLETED':
        notify(instance.patient.user, N.Kind.DOCUMENT_READY, f"{title} is ready to review{_who(instance)}",
               "Check the extracted details against the original and confirm them.", '/patient/records')
    elif status == 'FAILED':
        notify(instance.patient.user, N.Kind.DOCUMENT_FAILED, f"{title} could not be read{_who(instance)}",
               instance.error_message or "Try a clearer photo or scan, then retry.", '/patient/records')
