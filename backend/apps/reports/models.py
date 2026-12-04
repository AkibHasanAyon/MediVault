from django.db import models
from django.utils.translation import gettext_lazy as _
from apps.common.models import TimeStampedUUIDModel

class MonthlyHealthReport(TimeStampedUUIDModel):
    patient = models.ForeignKey('patients.PatientProfile', on_delete=models.CASCADE, related_name='monthly_reports')
    report_year = models.PositiveSmallIntegerField()
    report_month = models.PositiveSmallIntegerField(help_text=_("Calendar month (1-12)"))
    report_title = models.CharField(max_length=255)
    
    # Aggregated metrics (deterministic math)
    glucose_readings_count = models.PositiveIntegerField(default=0)
    glucose_average_mmol = models.DecimalField(max_digits=4, decimal_places=1, null=True, blank=True)
    bp_readings_count = models.PositiveIntegerField(default=0)
    danger_alerts_count = models.PositiveIntegerField(default=0)
    # Null = unavailable (no scheduled doses in the month); never defaulted (PRD PR3).
    adherence_percentage = models.DecimalField(max_digits=5, decimal_places=2, null=True, blank=True)
    # Explicit denominator so "0%" is never ambiguous: doses taken out of doses scheduled.
    doses_taken = models.PositiveIntegerField(null=True, blank=True)
    doses_scheduled = models.PositiveIntegerField(null=True, blank=True)
    # PRD RPT-2: fewer than MIN_READINGS readings -> "Insufficient Data" layout, no AI narrative.
    is_insufficient_data = models.BooleanField(default=False)

    MIN_READINGS = 5
    
    # AI Clinical Narrative
    ai_summary_narrative = models.TextField(blank=True)
    # Where the narrative came from, so the UI can label it (AI-generated vs computed template).
    narrative_source = models.CharField(
        max_length=20,
        choices=[('AI', 'AI-generated'), ('TEMPLATE', 'Computed summary'), ('INSUFFICIENT', 'Insufficient data')],
        default='TEMPLATE',
    )
    pdf_file = models.FileField(upload_to='monthly_reports/%Y/%m/', blank=True, null=True)

    class Meta:
        verbose_name = _('Monthly Health Report')
        verbose_name_plural = _('Monthly Health Reports')
        unique_together = ('patient', 'report_year', 'report_month')
        ordering = ['-report_year', '-report_month']

    def __str__(self):
        return f"Report {self.report_year}-{self.report_month:02d} for {self.patient.user.full_name}"


class ReportShareLink(TimeStampedUUIDModel):
    """
    A temporary, read-only link to one monthly report PDF (design P30). Only a hash of the token is
    stored; anyone with the link can view that report until it expires or is revoked.
    """
    report = models.ForeignKey(MonthlyHealthReport, on_delete=models.CASCADE, related_name='share_links')
    token_hash = models.CharField(max_length=64, unique=True)
    expires_at = models.DateTimeField()
    revoked_at = models.DateTimeField(null=True, blank=True)
    view_count = models.PositiveIntegerField(default=0)
    last_viewed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        verbose_name = _('Report Share Link')
        verbose_name_plural = _('Report Share Links')
        ordering = ['-created_at']
