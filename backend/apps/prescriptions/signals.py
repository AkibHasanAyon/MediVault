import logging
from datetime import timedelta
from django.db.models.signals import post_save
from django.dispatch import receiver
from django.utils import timezone
from asgiref.sync import async_to_sync
from channels.layers import get_channel_layer

from apps.prescriptions.models import Prescription, PrescriptionMedication
from apps.medications.models import Medication
from apps.medications.services.schedule_builder import ScheduleBuilder
from apps.prescriptions.services.follow_up_service import FollowUpService
from apps.prescriptions.services.prescription_pdf import PrescriptionPDFBuilder

logger = logging.getLogger('medivault.prescriptions')

def sync_prescription_to_patient_roster(prescription: Prescription):
    """
    Closed-loop integration:
    Transforms clinician-authored prescription medications into active patient medications,
    creates customizable reminder slots, sets follow-up memory, and builds the PDF.
    """
    patient = prescription.patient

    # 1. Populate patient's active medication roster
    med_items = prescription.medications.all()
    created_meds = []
    for item in med_items:
        start = timezone.localdate()
        duration = item.duration_days or 0
        daily_slots = ScheduleBuilder.parse_dosage_pattern(item.frequency)
        defaults = {
            "family_member": prescription.family_member,
            "generic_name": item.generic_name,
            "strength": item.strength,
            "dosage_pattern": item.frequency,
            "start_date": start,
            # Last day of the course (inclusive), e.g. 30 days from today ends on day 30.
            "end_date": start + timedelta(days=duration - 1) if duration > 0 else None,
            # The prescription is clinically active, but reminders wait for patient review (§7.4).
            "is_active": True,
            "review_status": Medication.ReviewStatus.PENDING_REVIEW,
            "provenance": Medication.Provenance.CLINICIAN_AUTHORED,
        }
        if duration > 0 and daily_slots:
            # Total doses for the course: doses per day x days (e.g. 1+1+1 x 30 = 90).
            defaults["refill_remaining_doses"] = min(len(daily_slots) * duration, 32767)

        active_med, created = Medication.objects.get_or_create(
            patient=patient,
            source_prescription=prescription,
            name=item.brand_name,
            defaults=defaults,
        )
        if created:
            # Not activated until the patient reviews the times (§7.4 not_activated -> activated).
            ScheduleBuilder.generate_reminders_for_medication(active_med, enabled=False)
            created_meds.append(active_med)

    # 2. Schedule follow-up memory milestones
    if prescription.follow_up_date:
        FollowUpService.schedule_follow_up_milestones(prescription)

    # 3. Generate PDF if not already present
    if not prescription.pdf_file:
        try:
            PrescriptionPDFBuilder.generate_pdf(prescription)
        except Exception as e:
            logger.error("Failed to generate PDF on prescription sync: %s", str(e))

    # 4. Broadcast real-time WebSocket alert to patient
    try:
        channel_layer = get_channel_layer()
        if channel_layer:
            group_name = f"user_{patient.user.id}_alerts"
            payload = {
                "type": "prescription.created",
                "data": {
                    "prescription_id": str(prescription.id),
                    "doctor_name": f"Dr. {prescription.doctor.user.full_name}",
                    "clinic_name": prescription.clinic.name if prescription.clinic else "Chamber Consultation",
                    "medications_count": len(med_items),
                    "created_at": prescription.created_at.isoformat(),
                }
            }
            async_to_sync(channel_layer.group_send)(group_name, payload)
    except Exception as ws_err:
        logger.warning("WebSocket alert skipped or channel layer offline: %s", str(ws_err))

    # 5. Routine patient notification (email/SMS) so the patient knows to review the medicines
    #    and switch reminders on (PRD §7.4 Patient Notification).
    if created_meds:
        try:
            from apps.notifications.services import MessagingService
            target = prescription.family_member.full_name if prescription.family_member else patient.user.full_name
            MessagingService.send_notification(
                recipient_phone=patient.user.phone_number,
                recipient_email=patient.user.email,
                subject="New prescription in MediVault",
                body=(
                    f"Dr. {prescription.doctor.user.full_name} issued a new prescription for {target} "
                    f"with {len(med_items)} medicine(s). Open MediVault to review the medicines and "
                    f"turn on dose reminders."
                ),
            )
        except Exception as notify_err:
            logger.warning("New-prescription notification failed for %s: %s", prescription.id, notify_err)

    logger.info("Closed-loop prescription sync completed for prescription %s (%d medications synced)", prescription.id, len(created_meds))

