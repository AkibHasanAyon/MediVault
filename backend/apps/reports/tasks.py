import logging
from celery import shared_task
from django.utils import timezone

from apps.patients.models import PatientProfile
from .models import MonthlyHealthReport
from .services.pdf_builder import MonthlyReportBuilder
from apps.notifications.services import MessagingService

logger = logging.getLogger('medivault.reports')


@shared_task
def generate_monthly_health_reports(force: bool = False):
    """
    Celery Beat task for the 1st of each month (PRD RPT-1): generates the preceding calendar
    month's report for every patient.

    - Does nothing on any other day unless force=True.
    - Idempotent: patients who already have that month's report are skipped, so a re-run never
      regenerates PDFs or re-notifies.
    - Generation and delivery are separate steps (RPT-7): the "report ready" notice is a routine
      notification, sent once, only for newly generated reports.
    """
    today = timezone.localdate()
    if today.day != 1 and not force:
        logger.info("Monthly report task skipped: runs on the 1st (today is %s).", today)
        return 0

    if today.month == 1:
        target_year, target_month = today.year - 1, 12
    else:
        target_year, target_month = today.year, today.month - 1

    already_done = set(
        MonthlyHealthReport.objects.filter(report_year=target_year, report_month=target_month)
        .values_list('patient_id', flat=True)
    )
    patients = (PatientProfile.objects.select_related('user').exclude(id__in=already_done)
                .filter(user__deletion_requested_at__isnull=True))  # not for accounts being deleted (T10.100)

    generated_count = 0
    for patient in patients:
        try:
            report = MonthlyReportBuilder.generate_monthly_report(patient, target_year, target_month)
            generated_count += 1
        except Exception as e:
            logger.error("Failed to generate monthly report for patient %s: %s", patient.id, str(e))
            continue

        user = patient.user
        try:
            MessagingService.send_notification(
                recipient_phone=user.phone_number,
                recipient_email=user.email,
                subject=f"Your monthly health report is ready ({report.report_title})",
                body=(
                    f"Hello {user.full_name}, your health summary for {target_year}-{target_month:02d} "
                    f"is ready. Open MediVault to view or download it."
                ),
            )
        except Exception as e:
            logger.error("Report generated but notification failed for patient %s: %s", patient.id, str(e))

    logger.info("Generated %d monthly health reports for %d-%02d", generated_count, target_year, target_month)
    return generated_count
