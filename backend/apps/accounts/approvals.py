"""
Staff approval by a MediVault administrator (T10.52). Doctors are approved after their BM&DC
registration is checked; clinic assistants after their clinic confirms them. Each approval is
recorded (who, when) and the person is told in the app and by email.
"""
import logging

from django.db import transaction
from django.utils import timezone

from apps.common.i18n import in_language_of, tr

logger = logging.getLogger('medivault.accounts')


def _tell(user, render, link):
    """`render()` returns (title, body); it runs in the person's saved language."""
    from apps.notifications.inbox import notify
    from apps.notifications.services import MessagingService
    with in_language_of(user):
        title, body = render()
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
    _tell(profile.user, lambda: (
        tr("Your doctor account is verified"),
        tr("Your BM&DC registration has been checked. You can now see shared patient records, write prescriptions and run your chamber queue."),
    ), '/doctor')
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
    clinic = profile.clinic.name
    _tell(profile.user, lambda: (
        tr("Your desk at {0} is active", clinic),
        tr("An administrator approved your clinic assistant account for {0}. You can now issue serial tokens and manage the queue.", clinic),
    ), '/assistant')
    return True


@transaction.atomic
def deactivate_assistant(profile, admin_user):
    if not profile.is_active:
        return False
    profile.is_active = False
    profile.approved_by = admin_user
    profile.save(update_fields=['is_active', 'approved_by'])
    return True
