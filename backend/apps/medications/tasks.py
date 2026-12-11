import logging
from datetime import datetime, timedelta
from celery import shared_task
from django.db.models import Q
from django.utils import timezone

from .models import MedicationReminder
from apps.notifications.services import MessagingService

logger = logging.getLogger('medivault.medications')

LOOKBACK_MINUTES = 20

@shared_task
def dispatch_scheduled_medication_reminders():
    """
    Periodic Celery Beat task (e.g. running every 15 mins).
    Scans for active medication reminders scheduled within the current time window,
    and dispatches multichannel notifications (email/push/SMS).
    """
    now = timezone.localtime()

    # Look back over the last LOOKBACK_MINUTES (wider than the 15-min beat cadence so clock
    # drift never leaves a gap). Duplicates from overlapping windows are prevented by
    # MedicationReminder.last_dispatched_on.
    window_start_dt = now - timedelta(minutes=LOOKBACK_MINUTES)
    start_t, end_t = window_start_dt.time(), now.time()

    if window_start_dt.date() == now.date():
        time_filter = Q(reminder_time__gt=start_t, reminder_time__lte=end_t)
    else:
        # Window wraps past midnight, e.g. 23:45 -> 00:05.
        time_filter = Q(reminder_time__gt=start_t) | Q(reminder_time__lte=end_t)

    reminders = MedicationReminder.objects.filter(
        time_filter,
        is_enabled=True,
        medication__is_active=True,
        # Locked for deletion or deleted (T10.100): no more reminders.
        medication__patient__user__deletion_requested_at__isnull=True,
    ).select_related('medication__patient__user', 'medication__family_member')

    dispatched_count = 0
    for reminder in reminders:
        # The calendar date this dose belongs to (a 23:55 dose seen at 00:05 is yesterday's).
        dose_date = now.date() if reminder.reminder_time <= end_t else now.date() - timedelta(days=1)
        med = reminder.medication

        if reminder.last_dispatched_on == dose_date:
            continue
        if med.start_date and med.start_date > dose_date:
            continue
        if med.end_date and med.end_date < dose_date:
            continue

        try:
            patient_user = med.patient.user
            target_name = med.family_member.full_name if med.family_member else patient_user.full_name
            phone = patient_user.phone_number
            email = patient_user.email
            time_str = reminder.reminder_time.strftime('%I:%M %p')

            MessagingService.send_medication_reminder(
                recipient_phone=phone,
                recipient_email=email,
                patient_name=target_name,
                medication_name=med.name,
                strength=med.strength,
                time_str=time_str
            )
            reminder.last_dispatched_on = dose_date
            reminder.save(update_fields=['last_dispatched_on'])
            dispatched_count += 1
            logger.info("Dispatched medication reminder for %s (%s) to %s", med.name, time_str, target_name)
        except Exception as e:
            logger.error("Failed to dispatch reminder %s: %s", reminder.id, str(e))

    logger.info("Total medication reminders dispatched in current window: %d", dispatched_count)
    return dispatched_count

