"""
Follow-up tracking derived from prescriptions (PRD APT-1..4, designs P23 / D12).

A follow-up is the `follow_up_date` on the most recent prescription a doctor wrote for a person
(the account holder or one family profile). It is fulfilled once that person is seen by the same
doctor after the prescription (a finished queue visit or a completed appointment).
"""
from datetime import timedelta

from django.utils import timezone

from apps.appointments.models import Appointment, QueueEntry
from apps.prescriptions.models import Prescription

DUE_SOON_DAYS = 7


def _status(due, today):
    if due < today:
        return 'OVERDUE'
    if due <= today + timedelta(days=DUE_SOON_DAYS):
        return 'DUE_SOON'
    return 'UPCOMING'


def _latest_per_person(rx_qs):
    """Keep only the newest prescription per (doctor, patient, family member)."""
    latest = {}
    for rx in rx_qs.order_by('-created_at'):
        key = (rx.doctor_id, rx.patient_id, rx.family_member_id)
        latest.setdefault(key, rx)
    return list(latest.values())


def _seen_since(rx):
    since = timezone.localtime(rx.created_at).date()
    visited = QueueEntry.objects.filter(
        doctor_id=rx.doctor_id, patient_id=rx.patient_id, family_member_id=rx.family_member_id,
        state=QueueEntry.State.DONE, queue_date__gt=since,
    ).exists()
    if visited:
        return True
    return Appointment.objects.filter(
        doctor_id=rx.doctor_id, patient_id=rx.patient_id, family_member_id=rx.family_member_id,
        status=Appointment.Status.COMPLETED, scheduled_date__gt=since,
    ).exists()


def _booked_after(rx):
    since = timezone.localtime(rx.created_at).date()
    return Appointment.objects.filter(
        doctor_id=rx.doctor_id, patient_id=rx.patient_id, family_member_id=rx.family_member_id,
        # Strictly after the prescription day: a same-day appointment is the visit that produced it.
        status__in=[Appointment.Status.BOOKED, Appointment.Status.ARRIVED], scheduled_date__gt=since,
    ).order_by('scheduled_date').first()


def _row(rx, today):
    booked = _booked_after(rx)
    return {
        "prescription_id": str(rx.id),
        "prescribed_on": timezone.localtime(rx.created_at).date().isoformat(),
        "due_date": rx.follow_up_date.isoformat(),
        "status": _status(rx.follow_up_date, today),
        "days_until_due": (rx.follow_up_date - today).days,
        "notes": rx.follow_up_notes,
        "diagnosis": rx.diagnosis,
        "doctor_profile_id": str(rx.doctor_id),
        "doctor_name": rx.doctor.user.full_name,
        "clinic_id": str(rx.clinic_id) if rx.clinic_id else None,
        "clinic_name": rx.clinic.name if rx.clinic_id else None,
        "family_member_id": str(rx.family_member_id) if rx.family_member_id else None,
        "family_member_name": rx.family_member.full_name if rx.family_member_id else None,
        "booked_appointment": (
            {"id": str(booked.id), "scheduled_date": booked.scheduled_date.isoformat()} if booked else None
        ),
    }


def follow_ups_for_patient(patient):
    """Open follow-ups for a patient's account (all of their family profiles included)."""
    today = timezone.localdate()
    rx_qs = Prescription.objects.filter(patient=patient, follow_up_date__isnull=False).select_related(
        'doctor__user', 'clinic', 'family_member')
    rows = [_row(rx, today) for rx in _latest_per_person(rx_qs) if not _seen_since(rx)]
    return sorted(rows, key=lambda r: r["due_date"])


def follow_ups_due_for_doctor(doctor, within_days=DUE_SOON_DAYS):
    """This doctor's patients whose follow-up is overdue or due within `within_days` and who have not been seen."""
    today = timezone.localdate()
    rx_qs = Prescription.objects.filter(
        doctor=doctor, follow_up_date__isnull=False, follow_up_date__lte=today + timedelta(days=within_days),
    ).select_related('doctor__user', 'clinic', 'family_member', 'patient__user')
    rows = []
    for rx in _latest_per_person(rx_qs):
        if _seen_since(rx):
            continue
        row = _row(rx, today)
        row["patient_name"] = rx.patient.user.full_name
        row["patient_phone"] = rx.patient.user.phone_number
        rows.append(row)
    return sorted(rows, key=lambda r: r["due_date"])
