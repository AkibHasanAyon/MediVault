import logging
from datetime import datetime, date
from django.db import IntegrityError, transaction
from django.utils import timezone
from django.db.models import Max
from rest_framework import status, permissions
from rest_framework.views import APIView
from django.core.exceptions import ValidationError as DjangoValidationError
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
    QueueTransitionError, transition_entry, estimate_wait_minutes, wait_estimate,
)
from apps.notifications.services import MessagingService
from apps.common.i18n import tr

User = get_user_model()
logger = logging.getLogger('medivault.appointments')

TOKEN_ISSUE_ATTEMPTS = 3


def token_message(entry, estimate):
    """(subject, body) of the token message (A07); `estimate` is a wait_estimate() dict or minutes."""
    if isinstance(estimate, dict):
        if estimate.get("minutes") is None:
            wait_text = (f"{estimate.get('patients_ahead', 0)} patient(s) are ahead of you; "
                         f"we cannot estimate the wait yet.")
        else:
            wait_text = f"Estimated wait: about {estimate['minutes']} minutes (an estimate, not a promise)."
    else:
        wait_text = f"Estimated wait: about {estimate} minutes."
    who = f" for {entry.family_member.full_name}" if entry.family_member_id else ""
    body = (
        f"Your serial token{who} is {entry.token_display} for Dr. {entry.doctor.user.full_name} at "
        f"{entry.clinic.name}. {wait_text} "
        f"We will notify you when it is nearly your turn."
    )
    return f"MediVault serial token {entry.token_display}", body


def notify_token_issued(entry, patient_user, estimate) -> str:
    """Email the token message and record the outcome on the entry (SUBMITTED / FAILED / NO_CONTACT)."""
    # Notifications go by email only (no SMS gateway): a phone-only patient cannot be told.
    if not patient_user.email:
        result = "NO_CONTACT"
    else:
        subject, body = token_message(entry, estimate)
        try:
            sent = MessagingService.send_notification(
                recipient_phone=patient_user.phone_number,
                recipient_email=patient_user.email,
                subject=subject,
                body=body,
            )
        except Exception:
            logger.exception("Token notification failed for queue entry %s", entry.id)
            sent = False
        result = "SUBMITTED" if sent else "FAILED"
    entry.notification_status = result
    entry.notified_at = timezone.now()
    entry.save(update_fields=['notification_status', 'notified_at'])
    return result


class QueueMessageView(APIView):
    """
    GET  /api/v1/assistant/queue/{id}/message/          what the patient was (or would be) sent, and the outcome
    POST /api/v1/assistant/queue/{id}/message/          send it again (e.g. after a failure), with a fresh estimate
    Design A07: "submitted" is never shown as "delivered".
    """
    permission_classes = [permissions.IsAuthenticated, IsClinicAssistant]

    def _entry(self, request, pk):
        qs = QueueEntry.objects.select_related('clinic', 'doctor__user', 'patient__user', 'family_member')
        if hasattr(request.user, 'assistant_profile'):
            qs = qs.filter(clinic_id=request.user.assistant_profile.clinic_id)
        return qs.filter(pk=pk).first()

    def _payload(self, entry):
        estimate = wait_estimate(entry.clinic_id, entry.doctor_id, entry.queue_date)
        subject, body = token_message(entry, estimate)
        return {
            "status": entry.notification_status or None,
            "notified_at": entry.notified_at.isoformat() if entry.notified_at else None,
            "has_email": bool(entry.patient.user.email),
            "subject": subject,
            "body": body,
        }

    def get(self, request, pk):
        entry = self._entry(request, pk)
        if entry is None:
            return Response({"error": tr("Queue entry not found.")}, status=status.HTTP_404_NOT_FOUND)
        return Response({"success": True, "data": self._payload(entry)})

    def post(self, request, pk):
        entry = self._entry(request, pk)
        if entry is None:
            return Response({"error": tr("Queue entry not found.")}, status=status.HTTP_404_NOT_FOUND)
        if entry.state not in (QueueEntry.State.WAITING, QueueEntry.State.CALLED_IN):
            return Response({"error": tr("Messages can only be resent while the patient is waiting.")}, status=status.HTTP_409_CONFLICT)
        estimate = wait_estimate(entry.clinic_id, entry.doctor_id, entry.queue_date)
        notify_token_issued(entry, entry.patient.user, estimate)
        return Response({"success": True, "data": self._payload(entry)})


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
            return None, Response({"error": tr("You can only manage your own clinic's queue.")}, status=status.HTTP_403_FORBIDDEN)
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
            return Response({"error": tr("Doctor not found.")}, status=status.HTTP_404_NOT_FOUND)
        if not doctor.is_verified_practitioner:
            # Patients must not be queued for a doctor whose BM&DC registration is unconfirmed.
            return Response(
                {"code": "DOCTOR_NOT_VERIFIED",
                 "error": tr("{0}'s BM&DC registration is not verified yet, so tokens cannot be issued.", doctor.user.full_name)},
                status=status.HTTP_400_BAD_REQUEST,
            )

        # 2. Resolve clinic (assistants are locked to their own clinic)
        clinic_id, denied = resolve_scoped_clinic_id(request, clinic_id)
        if denied:
            return denied
        if not clinic_id:
            assoc = doctor.clinic_associations.first()
            if not assoc:
                return Response({"error": tr("clinic_id is required.")}, status=status.HTTP_400_BAD_REQUEST)
            clinic_id = assoc.clinic_id
        clinic = Clinic.objects.filter(id=clinic_id).first()
        if clinic is None:
            return Response({"error": tr("Clinic not found.")}, status=status.HTTP_404_NOT_FOUND)
        # A token is a slot in one doctor's chamber at this clinic; refuse doctors who don't sit here.
        if not doctor.clinic_associations.filter(clinic_id=clinic.id).exists():
            return Response(
                {"error": tr("{0} does not hold a chamber at {1}.", doctor.user.full_name, clinic.name)},
                status=status.HTTP_400_BAD_REQUEST,
            )

        # 3. Resolve or create Patient
        patient_user = User.objects.filter(phone_number=patient_phone).first()
        if not patient_user:
            # Sign-in codes go by email only, so a new walk-in patient may give an email at the desk
            # to use MediVault later. Only for new accounts: the desk never changes an existing one.
            patient_email = str(request.data.get('patient_email') or '').strip().lower() or None
            if patient_email:
                from django.core.validators import validate_email
                try:
                    validate_email(patient_email)
                except DjangoValidationError:
                    return Response({"patient_email": [tr("Enter a valid email address.")]}, status=status.HTTP_400_BAD_REQUEST)
                if User.objects.filter(email__iexact=patient_email).exists():
                    return Response({"patient_email": [tr("This email already belongs to another MediVault account.")]},
                                    status=status.HTTP_400_BAD_REQUEST)
            patient_user = User.objects.create_user(
                phone_number=patient_phone,
                full_name=patient_name,
                role=User.Role.PATIENT,
                email=patient_email,
            )
            # PatientProfile is auto-created by post_save signal
            patient_profile = patient_user.patient_profile
            patient_profile.gender = gender
            patient_profile.save(update_fields=['gender'])
        else:
            if patient_user.role != User.Role.PATIENT:
                # Never turn a doctor/assistant/admin account into a patient record.
                return Response({"error": tr("This phone number belongs to a staff account, not a patient.")}, status=status.HTTP_400_BAD_REQUEST)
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
            if family_member is None:
                # Never fall back to the account holder: the token would be for the wrong person.
                return Response({"family_member_id": [tr("This family profile does not belong to this patient.")]},
                                status=status.HTTP_400_BAD_REQUEST)

        # 5. Resolve Appointment if given
        appointment = None
        if appointment_id:
            # Only this patient's booking with this doctor at this clinic can be checked in.
            appointment = Appointment.objects.filter(
                id=appointment_id, clinic=clinic, doctor=doctor, patient=patient_profile
            ).first()
            if appointment is None:
                return Response({"error": tr("Appointment not found for this patient, doctor and clinic.")}, status=status.HTTP_400_BAD_REQUEST)
            if QueueEntry.objects.filter(appointment=appointment).exists():
                return Response({"error": tr("This appointment has already been checked in.")}, status=status.HTTP_409_CONFLICT)

        # 6. Wait estimate from completed-visit averages (PRD AS-4)
        today = timezone.localdate()
        waiting_count = QueueEntry.objects.filter(
            clinic=clinic, doctor=doctor, queue_date=today, state=QueueEntry.State.WAITING,
        ).count()
        estimate = wait_estimate(clinic.id, doctor.id, today)
        # The stored field is non-null; keep the legacy default there, but report honestly below.
        estimated_wait_minutes = estimate["minutes"] if estimate["minutes"] is not None else estimate_wait_minutes(clinic.id, doctor.id, today)

        # One active token per patient (or family member) per doctor per day (T10.67).
        duplicate = QueueEntry.objects.filter(
            clinic=clinic, doctor=doctor, queue_date=today, patient=patient_profile, family_member=family_member,
            state__in=[QueueEntry.State.WAITING, QueueEntry.State.CALLED_IN, QueueEntry.State.IN_CHAMBER],
        ).first()
        if duplicate is not None:
            return Response({
                "code": "ALREADY_IN_QUEUE",
                "error": tr("{0} is already active for this patient with this doctor today.", duplicate.token_display),
                "existing_token": duplicate.token_display,
            }, status=status.HTTP_409_CONFLICT)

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
                {"error": tr("Another token was issued at the same moment. Please try again.")},
                status=status.HTTP_409_CONFLICT,
            )

        entry_data = QueueEntrySerializer(entry).data

        # Token slip notification with the wait estimate (PRD AS-7). Delivery is not confirmed,
        # so the honest states are SUBMITTED / FAILED / NO_CONTACT.
        notification_status = notify_token_issued(entry, patient_user, estimate)

        # 8. Broadcast TOKEN_ISSUED event via WebSocket
        broadcast_queue_event(
            clinic_id=clinic.id,
            event_type='TOKEN_ISSUED',
            data=entry_data,
            doctor_id=doctor.id,
        )

        return Response({
            "success": True,
            "message": tr("Serial token {0} issued successfully.", entry.token_display),
            "data": entry_data,
            "position_in_queue": waiting_count + 1,
            "estimated_wait_minutes": estimated_wait_minutes,
            "wait_estimate": estimate,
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
            return Response({"error": tr("Queue entry not found.")}, status=status.HTTP_404_NOT_FOUND)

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
            "message": tr("Queue status updated to {0}.", new_state),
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



def _masked_name(full_name: str) -> str:
    """'Rahim Uddin Ahmed' -> 'Rahim A.' — enough to confirm identity at the desk, not to profile."""
    parts = [p for p in (full_name or '').split() if p]
    if not parts:
        return "Unnamed"
    return parts[0] if len(parts) == 1 else f"{parts[0]} {parts[-1][0]}."


class PatientLookupView(APIView):
    """
    GET /api/v1/assistant/queue/patients/lookup/?phone=01712345678

    Walk-in step 1 (design A03/A03a): does this mobile number already belong to a MediVault
    patient? Returns a masked name and family-profile first names so the assistant can confirm
    in person, plus any token already active for them at this clinic today. No health data.
    """
    permission_classes = [permissions.IsAuthenticated, IsClinicAssistant]

    def get(self, request):
        from rest_framework import serializers as drf_serializers
        raw = (request.query_params.get('phone') or '').strip()
        try:
            phone = AssignTokenSerializer().validate_patient_phone(raw)
        except drf_serializers.ValidationError as exc:
            return Response({"phone": exc.detail}, status=status.HTTP_400_BAD_REQUEST)

        user = User.objects.filter(phone_number=phone, role=User.Role.PATIENT).select_related('patient_profile').first()
        if user is None or not hasattr(user, 'patient_profile'):
            return Response({"success": True, "found": False, "phone": phone}, status=status.HTTP_200_OK)

        profile = user.patient_profile
        clinic_id, denied = resolve_scoped_clinic_id(request, request.query_params.get('clinic_id'))
        if denied:
            return denied
        active = QueueEntry.objects.filter(
            patient=profile, queue_date=timezone.localdate(),
            state__in=[QueueEntry.State.WAITING, QueueEntry.State.CALLED_IN, QueueEntry.State.IN_CHAMBER],
        )
        if clinic_id:
            active = active.filter(clinic_id=clinic_id)
        return Response({
            "success": True,
            "found": True,
            "phone": phone,
            "patient": {
                "display_name": _masked_name(user.full_name),
                "gender": getattr(profile, 'gender', None),
                "family_members": [
                    {"id": str(fm.id), "first_name": (fm.full_name or '').split()[0] if fm.full_name else 'Member',
                     "relationship": fm.relationship}
                    for fm in profile.family_members.all()
                ],
            },
            "active_tokens_today": [
                {"token": e.token_display, "doctor_name": e.doctor.user.full_name, "state": e.state,
                 "family_member_id": str(e.family_member_id) if e.family_member_id else None}
                for e in active.select_related('doctor__user')
            ],
        }, status=status.HTTP_200_OK)
