import logging
from datetime import datetime, date
from django.db import IntegrityError, transaction
from django.utils import timezone
from django.db.models import Max
from rest_framework import status, permissions
from rest_framework.views import APIView
from rest_framework.response import Response
from django.contrib.auth import get_user_model

from apps.common.permissions import IsClinicAssistant, is_approved_assistant
from apps.appointments.models import QueueEntry, Appointment
from apps.appointments.serializers import (
    QueueEntrySerializer,
    AssignTokenSerializer,
    QueueStatusUpdateSerializer,
)
from apps.appointments.consumers import broadcast_queue_event
from apps.clinics.models import Clinic
from apps.doctors.models import DoctorProfile
from apps.patients.models import PatientProfile, FamilyMember
from apps.appointments.services.queue_state import (
    QueueTransitionError, transition_entry, estimate_wait_minutes,
)
from apps.notifications.services import MessagingService

User = get_user_model()
logger = logging.getLogger('medivault.appointments')

TOKEN_ISSUE_ATTEMPTS = 3


def notify_token_issued(entry, patient_user, estimated_wait_minutes) -> str:
    if not (patient_user.phone_number or patient_user.email):
        return "NO_CONTACT"
    body = (
        f"Your serial token is {entry.token_display} for Dr. {entry.doctor.user.full_name} at "
        f"{entry.clinic.name}. Estimated wait: about {estimated_wait_minutes} minutes. "
        f"We will notify you when it is nearly your turn."
    )
    try:
        sent = MessagingService.send_notification(
            recipient_phone=patient_user.phone_number,
            recipient_email=patient_user.email,
            subject=f"MediVault serial token {entry.token_display}",
            body=body,
        )
    except Exception:
        logger.exception("Token notification failed for queue entry %s", entry.id)
        sent = False
    return "SUBMITTED" if sent else "FAILED"


def resolve_scoped_clinic_id(request, requested_clinic_id=None):
    """
    The clinic an assistant-desk request may act on (PRD PR8 / AS-6):
    - an approved assistant ALWAYS works in their own clinic; naming another clinic is refused;
    - platform staff/admin may name any clinic (None = all clinics for read endpoints).
    Returns (clinic_id, error_response).
    """
    if is_approved_assistant(request.user):
        own = request.user.assistant_profile.clinic_id
        if requested_clinic_id and str(requested_clinic_id) != str(own):
            return None, Response({"error": "You can only manage your own clinic's queue."}, status=status.HTTP_403_FORBIDDEN)
        return own, None
    return requested_clinic_id, None


class AssignQueueTokenView(APIView):
    """
    POST /api/v1/assistant/queue/assign-token/
    Registers a walk-in or booked patient, generates daily sequential token (A-001, A-002),
    estimates wait time based on preceding queue length, and broadcasts WebSocket event.
    """
    permission_classes = [permissions.IsAuthenticated, IsClinicAssistant]

    def post(self, request):
        serializer = AssignTokenSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        patient_phone = data['patient_phone']
        patient_name = data.get('patient_name') or "Walk-in Patient"
        gender = data.get('gender', 'MALE')
        doctor_id = data['doctor_id']
        clinic_id = data.get('clinic_id')
        appointment_id = data.get('appointment_id')
        family_member_id = data.get('family_member_id')

        # 1. Resolve doctor
        doctor = DoctorProfile.objects.select_related('user').filter(id=doctor_id).first()
        if doctor is None:
            return Response({"error": "Doctor not found."}, status=status.HTTP_404_NOT_FOUND)

        # 2. Resolve clinic (assistants are locked to their own clinic)
        clinic_id, denied = resolve_scoped_clinic_id(request, clinic_id)
        if denied:
            return denied
        if not clinic_id:
            assoc = doctor.clinic_associations.first()
            if not assoc:
                return Response({"error": "clinic_id is required."}, status=status.HTTP_400_BAD_REQUEST)
            clinic_id = assoc.clinic_id
        clinic = Clinic.objects.filter(id=clinic_id).first()
        if clinic is None:
            return Response({"error": "Clinic not found."}, status=status.HTTP_404_NOT_FOUND)
        # A token is a slot in one doctor's chamber at this clinic; refuse doctors who don't sit here.
        if not doctor.clinic_associations.filter(clinic_id=clinic.id).exists():
            return Response(
                {"error": f"{doctor.user.full_name} does not hold a chamber at {clinic.name}."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        # 3. Resolve or create Patient
        patient_user = User.objects.filter(phone_number=patient_phone).first()
        if not patient_user:
            patient_user = User.objects.create_user(
                phone_number=patient_phone,
                full_name=patient_name,
                role=User.Role.PATIENT,
            )
            # PatientProfile is auto-created by post_save signal
            patient_profile = patient_user.patient_profile
            patient_profile.gender = gender
            patient_profile.save(update_fields=['gender'])
        else:
            if patient_user.role != User.Role.PATIENT:
                # Never turn a doctor/assistant/admin account into a patient record.
                return Response({"error": "This phone number belongs to a staff account, not a patient."}, status=status.HTTP_400_BAD_REQUEST)
            if not hasattr(patient_user, 'patient_profile'):
                patient_profile = PatientProfile.objects.create(
                    user=patient_user,
                    gender=gender,
                )
            else:
                patient_profile = patient_user.patient_profile

        # 4. Resolve Family Member if given
        family_member = None
        if family_member_id:
            family_member = FamilyMember.objects.filter(id=family_member_id, primary_account=patient_profile).first()

        # 5. Resolve Appointment if given
        appointment = None
        if appointment_id:
            # Only this patient's booking with this doctor at this clinic can be checked in.
            appointment = Appointment.objects.filter(
                id=appointment_id, clinic=clinic, doctor=doctor, patient=patient_profile
            ).first()
            if appointment is None:
                return Response({"error": "Appointment not found for this patient, doctor and clinic."}, status=status.HTTP_400_BAD_REQUEST)
            if QueueEntry.objects.filter(appointment=appointment).exists():
                return Response({"error": "This appointment has already been checked in."}, status=status.HTTP_409_CONFLICT)

        # 6. Wait estimate from completed-visit averages (PRD AS-4)
        today = timezone.localdate()
        waiting_count = QueueEntry.objects.filter(
            clinic=clinic, doctor=doctor, queue_date=today, state=QueueEntry.State.WAITING,
        ).count()
        estimated_wait_minutes = estimate_wait_minutes(clinic.id, doctor.id, today)

        # 7. Issue the next daily serial. Issuance is serialised on the doctor row and retried
        #    if two desks still race for the same number (unique clinic/doctor/date/token).
        entry = None
        for _attempt in range(TOKEN_ISSUE_ATTEMPTS):
            try:
                with transaction.atomic():
                    DoctorProfile.objects.select_for_update().filter(id=doctor.id).first()
                    max_token = QueueEntry.objects.filter(
                        clinic=clinic, doctor=doctor, queue_date=today,
                    ).aggregate(Max('token_number'))['token_number__max'] or 0
                    entry = QueueEntry.objects.create(
                        clinic=clinic,
                        doctor=doctor,
                        patient=patient_profile,
                        family_member=family_member,
                        appointment=appointment,
                        token_number=max_token + 1,
                        queue_date=today,
                        state=QueueEntry.State.WAITING,
                        estimated_wait_minutes=estimated_wait_minutes,
                    )
                    if appointment is not None:
                        appointment.status = Appointment.Status.ARRIVED
                        appointment.save(update_fields=['status'])
                break
            except IntegrityError:
                entry = None
        if entry is None:
            return Response(
                {"error": "Another token was issued at the same moment. Please try again."},
                status=status.HTTP_409_CONFLICT,
            )

        entry_data = QueueEntrySerializer(entry).data

        # Token slip notification with the wait estimate (PRD AS-7). Delivery is not confirmed,
        # so the honest states are SUBMITTED / FAILED / NO_CONTACT.
        notification_status = notify_token_issued(entry, patient_user, estimated_wait_minutes)

        # 8. Broadcast TOKEN_ISSUED event via WebSocket
        broadcast_queue_event(
            clinic_id=clinic.id,
            event_type='TOKEN_ISSUED',
            data=entry_data,
            doctor_id=doctor.id,
        )

        return Response({
            "success": True,
            "message": f"Serial token {entry.token_display} issued successfully.",
            "data": entry_data,
            "position_in_queue": waiting_count + 1,
            "estimated_wait_minutes": estimated_wait_minutes,
            "notification_status": notification_status,
        }, status=status.HTTP_201_CREATED)


class TodayQueueRosterView(APIView):
    """
    GET /api/v1/assistant/queue/today/
    Returns live roster of patients in chamber queue for today with status filters.
    """
    permission_classes = [permissions.IsAuthenticated, IsClinicAssistant]

    def get(self, request):
        clinic_id = request.query_params.get('clinic_id')
        doctor_id = request.query_params.get('doctor_id')
        state_filter = request.query_params.get('state')
        date_param = request.query_params.get('date')

        if date_param:
            try:
                target_date = datetime.strptime(date_param, '%Y-%m-%d').date()
            except ValueError:
                target_date = timezone.localdate()
        else:
            target_date = timezone.localdate()

        clinic_id, denied = resolve_scoped_clinic_id(request, clinic_id)
        if denied:
            return denied

        qs = QueueEntry.objects.filter(queue_date=target_date)

        if clinic_id:
            qs = qs.filter(clinic_id=clinic_id)
        if doctor_id:
            qs = qs.filter(doctor_id=doctor_id)
        if state_filter:
            qs = qs.filter(state=state_filter)

        entries = qs.order_by('token_number').select_related(
            'clinic', 'doctor__user', 'patient__user', 'family_member', 'appointment'
        )

        serializer = QueueEntrySerializer(entries, many=True)
        return Response({
            "success": True,
            "count": entries.count(),
            "date": target_date.isoformat(),
            "data": serializer.data,
        }, status=status.HTTP_200_OK)


class UpdateQueueStatusView(APIView):
    """
    PATCH /api/v1/assistant/queue/{id}/status/
    Updates queue entry state (e.g. SKIPPED, WAITING, NO_SHOW).
    """
    permission_classes = [permissions.IsAuthenticated, IsClinicAssistant]

    def patch(self, request, pk):
        entries = QueueEntry.objects.select_related('clinic', 'doctor__user', 'patient__user')
        if is_approved_assistant(request.user):
            # Other clinics' entries are indistinguishable from non-existent ones (no oracle).
            entries = entries.filter(clinic_id=request.user.assistant_profile.clinic_id)
        entry = entries.filter(id=pk).first()
        if entry is None:
            return Response({"error": "Queue entry not found."}, status=status.HTTP_404_NOT_FOUND)

        serializer = QueueStatusUpdateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        new_state = serializer.validated_data['state']
        old_state = entry.state

        try:
            transition_entry(entry, new_state, user=request.user)
        except QueueTransitionError as exc:
            return Response({"error": exc.message, "current_state": entry.state}, status=exc.status_code)

        entry_data = QueueEntrySerializer(entry).data

        if old_state == QueueEntry.State.CALLED_IN and new_state == QueueEntry.State.WAITING:
            event_name = 'CALL_IN_UNDONE'
        elif new_state == QueueEntry.State.SKIPPED:
            event_name = 'PATIENT_SKIPPED'
        else:
            event_name = 'QUEUE_STATUS_UPDATED'
        broadcast_queue_event(
            clinic_id=entry.clinic_id,
            event_type=event_name,
            data=entry_data,
            doctor_id=entry.doctor_id,
        )

        return Response({
            "success": True,
            "message": f"Queue status updated to {new_state}.",
            "data": entry_data,
        }, status=status.HTTP_200_OK)


class DailyQueueSummaryView(APIView):
    """
    GET /api/v1/assistant/queue/daily-summary/
    Aggregates end-of-day chamber queue metrics:
    - Registered vs seen
    - Average consultation and waiting times
    - No-show and cancellation rate
    """
    permission_classes = [permissions.IsAuthenticated, IsClinicAssistant]

    def get(self, request):
        clinic_id = request.query_params.get('clinic_id')
        doctor_id = request.query_params.get('doctor_id')
        date_param = request.query_params.get('date')

        if date_param:
            try:
                target_date = datetime.strptime(date_param, '%Y-%m-%d').date()
            except ValueError:
                target_date = timezone.localdate()
        else:
            target_date = timezone.localdate()

        clinic_id, denied = resolve_scoped_clinic_id(request, clinic_id)
        if denied:
            return denied

        qs = QueueEntry.objects.filter(queue_date=target_date)
        if clinic_id:
            qs = qs.filter(clinic_id=clinic_id)
        if doctor_id:
            qs = qs.filter(doctor_id=doctor_id)

        total_registered = qs.count()
        total_completed = qs.filter(state=QueueEntry.State.DONE).count()
        total_waiting = qs.filter(state=QueueEntry.State.WAITING).count()
        total_in_chamber = qs.filter(state__in=[QueueEntry.State.CALLED_IN, QueueEntry.State.IN_CHAMBER]).count()
        total_skipped = qs.filter(state=QueueEntry.State.SKIPPED).count()
        total_no_show = qs.filter(state=QueueEntry.State.NO_SHOW).count()

        # Average wait (created_at -> called_at) in minutes, over entries that were called in.
        wait_samples = [
            (called - created).total_seconds()
            for created, called in qs.filter(called_at__isnull=False).values_list('created_at', 'called_at')
            if (called - created).total_seconds() > 0
        ]
        # Average consultation (called_at -> completed_at), over completed visits only.
        done_qs = qs.filter(state=QueueEntry.State.DONE)
        consult_samples = [
            (completed - called).total_seconds()
            for called, completed in done_qs.filter(
                called_at__isnull=False, completed_at__isnull=False
            ).values_list('called_at', 'completed_at')
            if (completed - called).total_seconds() > 0
        ]
        incomplete_timestamps = total_completed - len(consult_samples)

        # PRD AS-8: never invent a number. With no usable timestamps the metric is null and the
        # desk shows "Unavailable".
        avg_wait_minutes = round(sum(wait_samples) / len(wait_samples) / 60, 1) if wait_samples else None
        avg_consult_minutes = round(sum(consult_samples) / len(consult_samples) / 60, 1) if consult_samples else None

        no_show_rate = round((total_no_show / total_registered * 100), 1) if total_registered > 0 else None

        return Response({
            "success": True,
            "date": target_date.isoformat(),
            "clinic_id": str(clinic_id) if clinic_id else None,
            "doctor_id": str(doctor_id) if doctor_id else None,
            "metrics": {
                "total_registered": total_registered,
                "total_completed": total_completed,
                "total_waiting": total_waiting,
                "total_in_chamber": total_in_chamber,
                "total_skipped": total_skipped,
                "total_no_show": total_no_show,
                "avg_wait_minutes": avg_wait_minutes,
                "avg_consultation_minutes": avg_consult_minutes,
                "consultation_samples": len(consult_samples),
                "completed_with_incomplete_timestamps": incomplete_timestamps,
                "no_show_rate_percent": no_show_rate,
            }
        }, status=status.HTTP_200_OK)

