"""
Staff approval by a MediVault administrator (T10.52). Doctors are approved after their BM&DC
registration is checked; clinic assistants after their clinic confirms them. Each approval is
recorded (who, when) and the person is told in the app and by email.
"""
import logging

from django.db import transaction
from django.utils import timezone

logger = logging.getLogger('medivault.accounts')


def _tell(user, title, body, link):
    from apps.notifications.inbox import notify
    from apps.notifications.services import MessagingService
    notify(user, 'ACCOUNT_APPROVED', title, body, link)
    try:
        MessagingService.send_notification(recipient_phone=user.phone_number, recipient_email=user.email,
                                           subject=f"MediVault: {title}", body=body)
    except Exception:
        logger.exception("Approval email failed for user %s", user.id)


@transaction.atomic
def approve_doctor(profile, admin_user):
    if profile.is_verified_practitioner:
        return False
    profile.is_verified_practitioner = True
    profile.verified_at = timezone.now()
    profile.verified_by = admin_user
    profile.save(update_fields=['is_verified_practitioner', 'verified_at', 'verified_by'])
    _tell(profile.user, "Your doctor account is verified",
          "Your BM&DC registration has been checked. You can now see shared patient records, write prescriptions and run your chamber queue.",
          '/doctor')
    return True


@transaction.atomic
def revoke_doctor(profile, admin_user):
    if not profile.is_verified_practitioner:
        return False
    profile.is_verified_practitioner = False
    profile.verified_at = None
    profile.verified_by = admin_user  # who revoked, for the audit trail
    profile.save(update_fields=['is_verified_practitioner', 'verified_at', 'verified_by'])
    return True


@transaction.atomic
def approve_assistant(profile, admin_user):
    if profile.is_active:
        return False
    profile.is_active = True
    profile.approved_at = timezone.now()
    profile.approved_by = admin_user
    profile.save(update_fields=['is_active', 'approved_at', 'approved_by'])
    _tell(profile.user, f"Your desk at {profile.clinic.name} is active",
          f"An administrator approved your clinic assistant account for {profile.clinic.name}. You can now issue serial tokens and manage the queue.",
          '/assistant')
    return True


@transaction.atomic
def deactivate_assistant(profile, admin_user):
    if not profile.is_active:
        return False
    profile.is_active = False
    profile.approved_by = admin_user
    profile.save(update_fields=['is_active', 'approved_by'])
    return True
