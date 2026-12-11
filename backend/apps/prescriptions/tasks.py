import logging
from celery import shared_task
from django.utils import timezone
from apps.appointments.models import FollowUpReminder
from apps.common.i18n import in_language_of, tr
from apps.notifications.services import MessagingService

logger = logging.getLogger('medivault.prescriptions')

@shared_task
def dispatch_scheduled_follow_up_reminders():
    """
    Periodic Celery Beat task running daily.
    Dispatches due escalated follow-up reminders (2.5 months, 1 week, due date)
    via email / SMS.
    """
    today = timezone.localdate()
    due_reminders = FollowUpReminder.objects.filter(
        due_date__lte=today,
        is_dispatched=False,
        patient__user__deletion_requested_at__isnull=True,  # not for accounts being deleted (T10.100)
    ).select_related('patient__user', 'doctor__user', 'prescription')

    dispatched_count = 0
    for reminder in due_reminders:
        try:
            patient_user = reminder.patient.user
            doctor_name = reminder.doctor.user.full_name
            due = reminder.prescription.follow_up_date if reminder.prescription_id else reminder.due_date

            # Written in the patient's saved language (in-app notice and email alike).
            with in_language_of(patient_user):
                if reminder.milestone_stage == FollowUpReminder.Milestone.DUE_DATE:
                    title = tr("Follow-up due today: Dr. {0}", doctor_name)
                    subject = tr("Follow-up reminder (Due Today)")
                    msg_body = tr("Your scheduled medical follow-up consultation with Dr. {0} is due today.", doctor_name)
                elif reminder.milestone_stage == FollowUpReminder.Milestone.ONE_WEEK_BEFORE:
                    title = tr("Follow-up upcoming next week: Dr. {0}", doctor_name)
                    subject = tr("Follow-up reminder (Upcoming Next Week)")
                    msg_body = tr("Reminder: Your medical follow-up with Dr. {0} is scheduled for next week ({1}).", doctor_name, due)
                else:
                    title = tr("Follow-up advance health notice: Dr. {0}", doctor_name)
                    subject = tr("Follow-up reminder (Advance Health Notice)")
                    msg_body = tr("Advance Notice: Your periodic health review with Dr. {0} is approaching ({1}).", doctor_name, due)
                full_msg = tr("{0} Please book your appointment at your earliest convenience.", msg_body)

            from apps.notifications.inbox import notify
            notify(patient_user, 'FOLLOW_UP', title, full_msg, '/patient/appointments')

            # Routine reminder — not an emergency alert.
            MessagingService.send_notification(
                recipient_phone=patient_user.phone_number,
                recipient_email=patient_user.email,
                subject=subject,
                body=full_msg,
            )

            reminder.is_dispatched = True
            reminder.save(update_fields=['is_dispatched'])
            dispatched_count += 1
            logger.info("Dispatched follow-up reminder %s to %s", reminder.id, patient_user.phone_number)
        except Exception as e:
            logger.error("Failed to dispatch follow-up reminder %s: %s", reminder.id, str(e))

    logger.info("Total follow-up reminders dispatched: %d", dispatched_count)
    return dispatched_count

