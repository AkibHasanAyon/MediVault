import logging
import uuid
from datetime import datetime, time

from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from rest_framework import viewsets, permissions, status
from rest_framework.decorators import action
from rest_framework.response import Response

from .models import Medication, MedicationReminder, MedicationAdherence
from .serializers import (
    MedicationSerializer,
    MedicationAdherenceSerializer,
    RecordAdherenceInputSerializer,
    ConfirmMedicationReviewSerializer,
)
from .services.adherence import AdherenceEngine
from .services.schedule_builder import ScheduleBuilder
from apps.common.params import uuid_param as _uuid_param, int_param as _int_param
from apps.notifications.services import MessagingService

logger = logging.getLogger('medivault.medications')


def _on_course(queryset, day):
    """Medications whose course covers `day` (start_date <= day <= end_date, open-ended allowed)."""
    return queryset.filter(start_date__lte=day).filter(Q(end_date__isnull=True) | Q(end_date__gte=day))


@transaction.atomic
def log_dose(medication, reminder, action_val, scheduled_time, skip_reason=""):
    """
    Record a dose action (PRD MED-4). With a reminder slot there is at most one entry per slot
    per local day: repeating the same action is idempotent, a different action updates the entry.
    The refill counter only moves when the TAKEN status of the slot actually changes.
    Returns (entry, created, refreshed_medication).
    """
    medication = Medication.objects.select_for_update().get(pk=medication.pk)
    existing = None
    if reminder is not None:
        day = timezone.localdate(scheduled_time)
        day_start = timezone.make_aware(datetime.combine(day, time.min))
        day_end = timezone.make_aware(datetime.combine(day, time.max))
        existing = MedicationAdherence.objects.filter(
            medication=medication, reminder=reminder, scheduled_time__range=(day_start, day_end)
        ).order_by('-recorded_time').first()

    was_taken = bool(existing and existing.action == MedicationAdherence.Action.TAKEN)
    now_taken = action_val == MedicationAdherence.Action.TAKEN
    days_left_before = AdherenceEngine.refill_days_remaining(medication)

    if existing:
        existing.action = action_val
        existing.skip_reason = skip_reason
        existing.save(update_fields=['action', 'skip_reason'])
        entry, created = existing, False
    else:
        entry = MedicationAdherence.objects.create(
            medication=medication, reminder=reminder, action=action_val,
            scheduled_time=scheduled_time, skip_reason=skip_reason,
        )
        created = True

    if now_taken and not was_taken and medication.refill_remaining_doses > 0:
        medication.refill_remaining_doses -= 1
        medication.save(update_fields=['refill_remaining_doses'])
    elif was_taken and not now_taken:
        medication.refill_remaining_doses += 1
        medication.save(update_fields=['refill_remaining_doses'])

    # PRD MED-6: notify once when supply drops to the refill threshold.
    days_left_after = AdherenceEngine.refill_days_remaining(medication)
    threshold = AdherenceEngine.REFILL_ALERT_DAYS
    if (
        days_left_after is not None and days_left_after <= threshold
        and (days_left_before is None or days_left_before > threshold)
    ):
        _notify_refill_due(medication, days_left_after)

    return entry, created, medication


def _notify_refill_due(medication, days_left):
    user = medication.patient.user
    target = medication.family_member.full_name if medication.family_member else user.full_name
    try:
        MessagingService.send_notification(
            recipient_phone=user.phone_number,
            recipient_email=user.email,
            subject=f"Refill needed soon: {medication.name}",
            body=(
                f"{target}'s supply of {medication.name} ({medication.strength}) will last about "
                f"{days_left} more day(s) at the current schedule. Please arrange a refill."
            ),
        )
    except Exception:
        logger.exception("Failed to send refill alert for medication %s", medication.id)


class MedicationViewSet(viewsets.ModelViewSet):
    """
    Manages active medications, customized reminder alarms, daily dose logging,
    and adherence analytics.
    """
    permission_classes = [permissions.IsAuthenticated]
    serializer_class = MedicationSerializer

    def get_queryset(self):
        user = self.request.user
        if not hasattr(user, 'patient_profile'):
            return Medication.objects.none()

        qs = Medication.objects.filter(patient=user.patient_profile).prefetch_related('reminders')
        family_member_id = _uuid_param(self.request, 'family_member_id')
        if family_member_id:
            qs = qs.filter(family_member_id=family_member_id)

        is_active = self.request.query_params.get('is_active')
        if is_active is not None:
            active_bool = is_active.lower() in ['true', '1', 'yes']
            qs = qs.filter(is_active=active_bool)

        return qs

    def create(self, request, *args, **kwargs):
        if not hasattr(request.user, 'patient_profile'):
            return Response({"error": "Only patients can add medications to their own list."}, status=status.HTTP_403_FORBIDDEN)
        return super().create(request, *args, **kwargs)

    def _dose_response(self, entry, medication, http_status):
        days_left = AdherenceEngine.refill_days_remaining(medication)
        data = {
            "success": True,
            "message": f"Dose marked as {entry.action}.",
            "adherence_log": MedicationAdherenceSerializer(entry).data,
            "refill_remaining_doses": medication.refill_remaining_doses,
            "refill_days_remaining": days_left,
            "refill_alert": days_left is not None and days_left <= AdherenceEngine.REFILL_ALERT_DAYS,
            "status": entry.action,
        }
        if entry.action == MedicationAdherence.Action.SKIPPED:
            # Never advise a catch-up dose (PRD MED-4).
            data["clinical_safeguard"] = AdherenceEngine.SAFEGUARD_MISSED_DOSE_WARNING
        return Response(data, status=http_status)

    @action(detail=True, methods=['post'], url_path='record-adherence')
    def record_adherence(self, request, pk=None):
        """Logs a dose action: TAKEN, SKIPPED (reason required) or SNOOZED."""
        medication = self.get_object()
        serializer = RecordAdherenceInputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        reminder = None
        if data.get('reminder_id'):
            reminder = MedicationReminder.objects.filter(id=data['reminder_id'], medication=medication).first()
            if reminder is None:
                return Response({"error": "Reminder not found for this medication."}, status=status.HTTP_404_NOT_FOUND)

        entry, created, medication = log_dose(
            medication, reminder, data['action'], data.get('scheduled_time') or timezone.now(), data.get('skip_reason', '')
        )
        return self._dose_response(entry, medication, status.HTTP_201_CREATED if created else status.HTTP_200_OK)

    @action(detail=False, methods=['post'], url_path=r'reminders/(?P<reminder_id>[^/.]+)/action')
    def record_reminder_action(self, request, reminder_id=None):
        """Log a dose action directly against one of the patient's own reminder slots."""
        if not hasattr(request.user, 'patient_profile'):
            return Response({"error": "Medication reminder not found."}, status=status.HTTP_404_NOT_FOUND)
        try:
            reminder_uuid = uuid.UUID(str(reminder_id))
        except ValueError:
            return Response({"error": "Medication reminder not found."}, status=status.HTTP_404_NOT_FOUND)

        # Ownership check: only the patient's own reminders are addressable (no IDOR).
        reminder = MedicationReminder.objects.filter(
            id=reminder_uuid, medication__patient=request.user.patient_profile
        ).select_related('medication').first()
        if not reminder:
            return Response({"error": "Medication reminder not found."}, status=status.HTTP_404_NOT_FOUND)

        payload = {k: v for k, v in request.data.items()} if hasattr(request.data, 'items') else {}
        payload.setdefault('action', MedicationAdherence.Action.TAKEN)
        payload.pop('reminder_id', None)
        serializer = RecordAdherenceInputSerializer(data=payload)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        entry, _, medication = log_dose(
            reminder.medication, reminder, data['action'], timezone.now(), data.get('skip_reason', '')
        )
        return self._dose_response(entry, medication, status.HTTP_200_OK)

    @action(detail=True, methods=['post'], url_path='confirm-review')
    def confirm_review(self, request, pk=None):
        """
        Patient reviews a pending medication (from a digital prescription or confirmed upload)
        and activates its reminders, optionally with custom times (PRD §7.4, MED-3).
        """
        medication = self.get_object()
        serializer = ConfirmMedicationReviewSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        custom_times = serializer.validated_data.get('reminder_times')

        with transaction.atomic():
            if custom_times is not None:
                medication.reminders.all().delete()
                for t in sorted(set(custom_times)):
                    MedicationReminder.objects.create(
                        medication=medication, reminder_time=t, label="Custom Dose", is_enabled=True
                    )
            else:
                if not medication.reminders.exists():
                    ScheduleBuilder.generate_reminders_for_medication(medication)
                medication.reminders.update(is_enabled=True)

            medication.review_status = Medication.ReviewStatus.CONFIRMED
            medication.is_active = True
            medication.save(update_fields=['review_status', 'is_active'])

        medication.refresh_from_db()
        return Response({
            "success": True,
            "message": "Medication reviewed; reminders are now active." if medication.reminders.exists()
            else "Medication reviewed. No reminder times are set — add times to receive reminders.",
            "data": MedicationSerializer(medication, context={'request': request}).data,
        }, status=status.HTTP_200_OK)

    @action(detail=False, methods=['get'], url_path='today')
    def today_schedule(self, request):
        """
        Returns today's reminder slots for medications whose course covers today,
        annotated with TAKEN / SKIPPED / SNOOZED / PENDING.
        """
        user = request.user
        if not hasattr(user, 'patient_profile'):
            return Response({"error": "Only registered patients have active medication schedules."}, status=status.HTTP_403_FORBIDDEN)

        patient = user.patient_profile
        today_date = timezone.localdate()

        active_meds = _on_course(
            Medication.objects.filter(patient=patient, is_active=True), today_date
        ).prefetch_related('reminders')

        family_member_id = _uuid_param(request, 'family_member_id')
        if family_member_id:
            active_meds = active_meds.filter(family_member_id=family_member_id)

        today_start = timezone.make_aware(datetime.combine(today_date, time.min))
        today_end = timezone.make_aware(datetime.combine(today_date, time.max))

        today_logs = MedicationAdherence.objects.filter(
            medication__in=active_meds,
            scheduled_time__range=(today_start, today_end)
        ).order_by('recorded_time')
        logs_by_med_reminder = {}
        for log in today_logs:
            key = (str(log.medication_id), str(log.reminder_id) if log.reminder_id else None)
            logs_by_med_reminder[key] = log

        schedule_slots = []
        for med in active_meds:
            for reminder in med.reminders.filter(is_enabled=True):
                key = (str(med.id), str(reminder.id))
                logged = logs_by_med_reminder.get(key)
                schedule_slots.append({
                    "medication_id": str(med.id),
                    "medication_name": med.name,
                    "strength": med.strength,
                    "dosage_pattern": med.dosage_pattern,
                    "reminder_id": str(reminder.id),
                    "reminder_time": reminder.reminder_time.strftime('%I:%M %p'),
                    "raw_time": reminder.reminder_time.isoformat(),
                    "label": reminder.label,
                    "status": logged.action if logged else "PENDING",
                    "refill_remaining_doses": med.refill_remaining_doses,
                    "logged_at": logged.recorded_time.isoformat() if logged else None,
                })

        schedule_slots.sort(key=lambda s: s['raw_time'])

        total_slots = len(schedule_slots)
        taken_slots = sum(1 for s in schedule_slots if s['status'] == 'TAKEN')
        # No scheduled doses -> no percentage (PRD PR3: never default to 100%).
        adherence_percentage = round((taken_slots / total_slots) * 100) if total_slots > 0 else None

        return Response({
            "success": True,
            "date": str(today_date),
            "total_doses": total_slots,
            "doses_taken": taken_slots,
            "adherence_percentage": adherence_percentage,
            "doses": schedule_slots
        }, status=status.HTTP_200_OK)

    @action(detail=False, methods=['get'], url_path='adherence-stats')
    def adherence_stats(self, request):
        """Returns adherence analytics (% taken over completed days) for the last N days."""
        user = request.user
        if not hasattr(user, 'patient_profile'):
            return Response({"error": "Only registered patients have adherence analytics."}, status=status.HTTP_403_FORBIDDEN)

        days = _int_param(request, 'days', default=30, minimum=1, maximum=365)
        medication_id = _uuid_param(request, 'medication_id')

        if medication_id:
            med = Medication.objects.filter(id=medication_id, patient=user.patient_profile).first()
            if not med:
                return Response({"error": "Medication not found."}, status=status.HTTP_404_NOT_FOUND)
            stats = AdherenceEngine.calculate_medication_adherence(med, days=days)
        else:
            stats = AdherenceEngine.calculate_overall_patient_adherence(user.patient_profile, days=days)

        return Response({"success": True, "data": stats}, status=status.HTTP_200_OK)
