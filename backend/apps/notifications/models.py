from django.db import models

from apps.common.models import TimeStampedUUIDModel


class Notification(TimeStampedUUIDModel):
    """In-app notification shown in the notification centre (design P32)."""

    class Kind(models.TextChoices):
        PRESCRIPTION = 'PRESCRIPTION', 'New prescription'
        DANGER_ALERT = 'DANGER_ALERT', 'Danger alert'
        DOCUMENT_READY = 'DOCUMENT_READY', 'Document ready to review'
        DOCUMENT_FAILED = 'DOCUMENT_FAILED', 'Document could not be read'
        RECORDS_OPENED = 'RECORDS_OPENED', 'A doctor opened your shared records'
        QUEUE_TOKEN = 'QUEUE_TOKEN', 'Queue token issued'
        FOLLOW_UP = 'FOLLOW_UP'
        ACCOUNT_APPROVED = 'ACCOUNT_APPROVED'
        ALERT_RANGES = 'ALERT_RANGES'
        LAB_ORDER = 'LAB_ORDER'
        LAB_RESULT = 'LAB_RESULT'
        LAB_REVIEWED = 'LAB_REVIEWED'
        REPORT_VIEWED = 'REPORT_VIEWED'
        DATA_EXPORT = 'DATA_EXPORT', 'Data downloaded'
        ACCOUNT_DELETION = 'ACCOUNT_DELETION', 'Account deletion'

    user = models.ForeignKey('accounts.User', on_delete=models.CASCADE, related_name='notifications')
    kind = models.CharField(max_length=30, choices=Kind.choices, db_index=True)
    title = models.CharField(max_length=200)
    body = models.TextField(blank=True)
    # A frontend route to open, e.g. "/patient/medications" (never an external URL).
    link = models.CharField(max_length=200, blank=True)
    is_read = models.BooleanField(default=False, db_index=True)
    read_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ['-created_at']
        indexes = [models.Index(fields=['user', 'is_read', 'created_at'])]

    def __str__(self):
        return f"{self.kind} -> {self.user_id}: {self.title}"
