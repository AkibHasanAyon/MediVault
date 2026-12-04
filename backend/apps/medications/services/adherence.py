from datetime import date, timedelta
from typing import Dict, Any, Iterable, Optional

from django.db.models import Q
from django.utils import timezone

from apps.medications.models import Medication, MedicationAdherence


class AdherenceEngine:
    """
    Computes medication adherence (PRD MED-5) and provides clinically compliant guidance for
    missed doses.

        adherence % = doses TAKEN / doses SCHEDULED, over COMPLETED days only.

    - Scheduled doses = enabled reminder slots per day x days the medication's course covers
      within the window. Unlogged doses therefore count as missed.
    - The in-progress day (today) is excluded; the window and denominator are returned
      explicitly so the UI can state them.
    - No scheduled doses -> percentage is None ("Unavailable"), never a default 100% (PR3).
    """

    SAFEGUARD_MISSED_DOSE_WARNING = (
        "Never take a double or extra dose to make up for a missed dose. "
        "Take the next dose at your regularly scheduled time. "
        "Consult your physician or pharmacist if you missed multiple consecutive doses."
    )

    REFILL_ALERT_DAYS = 5  # PRD MED-6

    # ── Core calculation ────────────────────────────────────────────────────

    @staticmethod
    def slots_per_day(medication: Medication) -> int:
        """Scheduled doses per day: enabled reminder slots, else the prescribed pattern."""
        enabled = medication.reminders.filter(is_enabled=True).count()
        if enabled:
            return enabled
        from apps.medications.services.schedule_builder import ScheduleBuilder
        return len(ScheduleBuilder.parse_dosage_pattern(medication.dosage_pattern))

    @staticmethod
    def _course_days(medication: Medication, start: date, end: date) -> int:
        """Number of days in [start, end] covered by the medication's course."""
        lo = max(start, medication.start_date) if medication.start_date else start
        hi = min(end, medication.end_date) if medication.end_date else end
        return max((hi - lo).days + 1, 0)

    @classmethod
    def _compute(cls, medications: Iterable[Medication], start: date, end: date) -> Dict[str, Any]:
        scheduled = taken = skipped = snoozed = 0
        for med in medications:
            slots_per_day = cls.slots_per_day(med)
            days = cls._course_days(med, start, end)
            if not slots_per_day or not days:
                continue
            scheduled += slots_per_day * days
            logs = MedicationAdherence.objects.filter(
                medication=med, scheduled_time__date__gte=start, scheduled_time__date__lte=end
            )
            if med.start_date:
                logs = logs.filter(scheduled_time__date__gte=med.start_date)
            if med.end_date:
                logs = logs.filter(scheduled_time__date__lte=med.end_date)
            taken += logs.filter(action=MedicationAdherence.Action.TAKEN).count()
            skipped += logs.filter(action=MedicationAdherence.Action.SKIPPED).count()
            snoozed += logs.filter(action=MedicationAdherence.Action.SNOOZED).count()

        taken = min(taken, scheduled)
        percentage: Optional[float] = round(taken / scheduled * 100.0, 1) if scheduled else None
        return {
            "window_start": str(start),
            "window_end": str(end),
            "excludes_today": True,
            "scheduled_doses": scheduled,
            "taken_count": taken,
            "skipped_count": skipped,
            "snoozed_count": snoozed,
            "missed_count": max(scheduled - taken - skipped, 0),
            "adherence_percentage": percentage,
        }

    @staticmethod
    def _completed_window(days: int):
        end = timezone.localdate() - timedelta(days=1)  # today is in progress
        start = end - timedelta(days=days - 1)
        return start, end

    # ── Public API ──────────────────────────────────────────────────────────

    @classmethod
    def calculate_medication_adherence(cls, medication: Medication, days: int = 30) -> Dict[str, Any]:
        """Adherence for one medication over the last `days` completed days."""
        start, end = cls._completed_window(days)
        result = cls._compute([medication], start, end)
        result.update({
            "medication_id": str(medication.id),
            "medication_name": medication.name,
            "period_days": days,
            "total_logged_doses": result["taken_count"] + result["skipped_count"] + result["snoozed_count"],
            "clinical_safeguard": cls.SAFEGUARD_MISSED_DOSE_WARNING,
        })
        return result

    @classmethod
    def patient_medications_in_period(cls, patient, start: date, end: date):
        """Confirmed medications whose course overlaps [start, end]."""
        return Medication.objects.filter(
            patient=patient, review_status=Medication.ReviewStatus.CONFIRMED,
        ).filter(
            Q(start_date__lte=end) & (Q(end_date__isnull=True) | Q(end_date__gte=start))
        ).prefetch_related('reminders')

    @classmethod
    def calculate_patient_adherence_for_period(cls, patient, start: date, end: date) -> Dict[str, Any]:
        """Aggregate adherence across a patient's medications for an explicit date range (e.g. a report month)."""
        meds = list(cls.patient_medications_in_period(patient, start, end))
        result = cls._compute(meds, start, end)
        result["medications_count"] = len(meds)
        return result

    @classmethod
    def calculate_overall_patient_adherence(cls, patient, days: int = 30) -> Dict[str, Any]:
        """Aggregate adherence across all of a patient's medications over the last `days` completed days."""
        start, end = cls._completed_window(days)
        result = cls.calculate_patient_adherence_for_period(patient, start, end)
        return {
            "period_days": days,
            "window_start": result["window_start"],
            "window_end": result["window_end"],
            "excludes_today": True,
            "active_medications_count": result["medications_count"],
            "overall_adherence_percentage": result["adherence_percentage"],
            "total_doses_taken": result["taken_count"],
            "total_doses_skipped": result["skipped_count"],
            "total_doses_missed": result["missed_count"],
            "total_doses_scheduled": result["scheduled_doses"],
            "clinical_safeguard": cls.SAFEGUARD_MISSED_DOSE_WARNING,
        }

    # ── Refill anticipation (MED-6) ─────────────────────────────────────────

    @classmethod
    def refill_days_remaining(cls, medication: Medication) -> Optional[int]:
        """Whole days of supply left at the current schedule; None if the schedule is unknown."""
        if not getattr(medication, 'supply_updated_at', None):
            return None  # supply never entered: no estimate, no alert
        per_day = cls.slots_per_day(medication)
        if not per_day:
            return None
        return medication.refill_remaining_doses // per_day
