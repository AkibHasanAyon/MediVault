import logging
import uuid
from datetime import datetime, time, timedelta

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
from apps.common.params import uuid_param as _uuid_param, int_param as _int_param, scope_to_profile
from apps.notifications.services import MessagingService
from apps.common.i18n import tr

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

    tracked = medication.supply_updated_at is not None
    if tracked and now_taken and not was_taken and medication.refill_remaining_doses > 0:
        medication.refill_remaining_doses -= 1
        medication.save(update_fields=['refill_remaining_doses'])
    elif tracked and was_taken and not now_taken:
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
        if self.action == 'list':
            qs = scope_to_profile(qs, self.request)

        is_active = self.request.query_params.get('is_active')
        if is_active is not None:
            active_bool = is_active.lower() in ['true', '1', 'yes']
            qs = qs.filter(is_active=active_bool)

        return qs

    def create(self, request, *args, **kwargs):
        if not hasattr(request.user, 'patient_profile'):
            return Response({"error": tr("Only patients can add medications to their own list.")}, status=status.HTTP_403_FORBIDDEN)
        return super().create(request, *args, **kwargs)

    def _dose_response(self, entry, medication, http_status):
        days_left = AdherenceEngine.refill_days_remaining(medication)
        data = {
            "success": True,
            "message": tr("Dose marked as {0}.", entry.action),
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

    @action(detail=True, methods=['post'], url_path='reminders')
    def set_reminders(self, request, pk=None):
        """
        POST /api/v1/medications/{id}/reminders/ {"reminder_times": ["08:00", "21:00"]} — replace the
        reminder times of a confirmed medicine; [] turns reminders off (T10.78, design P21c).
        Old reminders are disabled rather than deleted so past dose history keeps its slots.
        """
        medication = self.get_object()
        if medication.review_status != Medication.ReviewStatus.CONFIRMED:
            return Response({"error": tr("Confirm this medicine first; reminder times are chosen when you confirm it.")},
                            status=status.HTTP_409_CONFLICT)
        serializer = ConfirmMedicationReviewSerializer(data={"reminder_times": request.data.get('reminder_times', [])})
        serializer.is_valid(raise_exception=True)
        times = sorted(set(serializer.validated_data.get('reminder_times') or []))
        with transaction.atomic():
            medication.reminders.filter(is_enabled=True).update(is_enabled=False)
            for t in times:
                existing = medication.reminders.filter(reminder_time=t).first()
                if existing:
                    existing.is_enabled = True
                    existing.save(update_fields=['is_enabled'])
                else:
                    MedicationReminder.objects.create(medication=medication, reminder_time=t,
                                                      label=f"Dose at {t.strftime('%H:%M')}", is_enabled=True)
        medication.refresh_from_db()
        return Response({"success": True, "data": MedicationSerializer(medication).data})

    @action(detail=True, methods=['post'], url_path='supply')
    def set_supply(self, request, pk=None):
        """
        POST /api/v1/medications/{id}/supply/ (T10.28)
          {"doses_on_hand": 28}  -> start or reset tracking with this count
          {"add_doses": 30}      -> a refill was bought; add to the current count
          {"doses_on_hand": null} -> stop tracking
        Taking a dose counts down; refill alerts use the estimate only while tracking.
        """
        medication = self.get_object()
        data = request.data
        if 'add_doses' in data:
            if medication.supply_updated_at is None:
                return Response({"add_doses": [tr("Enter how many doses you have first.")]}, status=status.HTTP_400_BAD_REQUEST)
            try:
                n = int(data.get('add_doses'))
            except (TypeError, ValueError):
                n = -1
            if not 1 <= n <= 1000:
                return Response({"add_doses": [tr("Enter a number from 1 to 1000.")]}, status=status.HTTP_400_BAD_REQUEST)
            medication.refill_remaining_doses = min(medication.refill_remaining_doses + n, 32767)
        elif data.get('doses_on_hand') is None and 'doses_on_hand' in data:
            medication.supply_updated_at = None
            medication.save(update_fields=['supply_updated_at'])
            return Response({"success": True, "data": MedicationSerializer(medication).data})
        else:
            try:
                n = int(data.get('doses_on_hand'))
            except (TypeError, ValueError):
                n = -1
            if not 0 <= n <= 2000:
                return Response({"doses_on_hand": [tr("Enter a number from 0 to 2000.")]}, status=status.HTTP_400_BAD_REQUEST)
            medication.refill_remaining_doses = n
        medication.supply_updated_at = timezone.now()
        medication.save(update_fields=['refill_remaining_doses', 'supply_updated_at'])
        return Response({"success": True, "data": MedicationSerializer(medication).data})

    @action(detail=True, methods=['get'], url_path='history')
    def history(self, request, pk=None):
        """Dose log for one medicine (taken / skipped with reason / snoozed), newest first (T10.27)."""
        medication = self.get_object()
        days = _int_param(request, 'days', default=30, minimum=1, maximum=365)
        since = timezone.now() - timedelta(days=days)
        logs = medication.adherence_logs.filter(scheduled_time__gte=since).order_by('-scheduled_time')[:500]
        return Response({
            "success": True,
            "period_days": days,
            "data": MedicationAdherenceSerializer(logs, many=True).data,
        }, status=status.HTTP_200_OK)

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
                return Response({"error": tr("Reminder not found for this medication.")}, status=status.HTTP_404_NOT_FOUND)

        entry, created, medication = log_dose(
            medication, reminder, data['action'], data.get('scheduled_time') or timezone.now(), data.get('skip_reason', '')
        )
        return self._dose_response(entry, medication, status.HTTP_201_CREATED if created else status.HTTP_200_OK)

    @action(detail=False, methods=['post'], url_path=r'reminders/(?P<reminder_id>[^/.]+)/action')
    def record_reminder_action(self, request, reminder_id=None):
        """Log a dose action directly against one of the patient's own reminder slots."""
        if not hasattr(request.user, 'patient_profile'):
            return Response({"error": tr("Medication reminder not found.")}, status=status.HTTP_404_NOT_FOUND)
        try:
            reminder_uuid = uuid.UUID(str(reminder_id))
        except ValueError:
            return Response({"error": tr("Medication reminder not found.")}, status=status.HTTP_404_NOT_FOUND)

        # Ownership check: only the patient's own reminders are addressable (no IDOR).
        reminder = MedicationReminder.objects.filter(
            id=reminder_uuid, medication__patient=request.user.patient_profile
        ).select_related('medication').first()
        if not reminder:
            return Response({"error": tr("Medication reminder not found.")}, status=status.HTTP_404_NOT_FOUND)

        payload = {k: v for k, v in request.data.items()} if hasattr(request.data, 'items') else {}
        payload.setdefault('action', MedicationAdherence.Action.TAKEN)
        payload.pop('reminder_id', None)
        serializer = RecordAdherenceInputSerializer(data=payload)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        # The dose is the one scheduled for this reminder's slot today, not "whenever the button
        # was pressed" — otherwise the dose log and adherence show the wrong due time.
        slot_time = timezone.make_aware(datetime.combine(timezone.localdate(), reminder.reminder_time))
        entry, _, medication = log_dose(
            reminder.medication, reminder, data['action'], slot_time, data.get('skip_reason', '')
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
            return Response({"error": tr("Only registered patients have active medication schedules.")}, status=status.HTTP_403_FORBIDDEN)

        patient = user.patient_profile
        today_date = timezone.localdate()

        active_meds = _on_course(
            Medication.objects.filter(patient=patient, is_active=True), today_date
        ).prefetch_related('reminders')

        active_meds = scope_to_profile(active_meds, request)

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
            return Response({"error": tr("Only registered patients have adherence analytics.")}, status=status.HTTP_403_FORBIDDEN)

        days = _int_param(request, 'days', default=30, minimum=1, maximum=365)
        medication_id = _uuid_param(request, 'medication_id')

        if medication_id:
            med = Medication.objects.filter(id=medication_id, patient=user.patient_profile).first()
            if not med:
                return Response({"error": tr("Medication not found.")}, status=status.HTTP_404_NOT_FOUND)
            stats = AdherenceEngine.calculate_medication_adherence(med, days=days)
        else:
            stats = AdherenceEngine.calculate_overall_patient_adherence(user.patient_profile, days=days)

        return Response({"success": True, "data": stats}, status=status.HTTP_200_OK)
