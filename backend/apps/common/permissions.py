from rest_framework import permissions
from django.utils import timezone
from apps.sharing.models import ConsultationShare

class IsPatient(permissions.BasePermission):
    """Allows access strictly to authenticated patient accounts."""
    message = "Access restricted to registered patient accounts."

    def has_permission(self, request, view):
        return bool(request.user and request.user.is_authenticated and request.user.role == 'PATIENT')


def is_verified_doctor(user) -> bool:
    """True only for DOCTOR accounts whose BM&DC registration has been verified (PRD AUTH-7)."""
    if not (user and user.is_authenticated and user.role == 'DOCTOR'):
        return False
    profile = getattr(user, 'doctor_profile', None)
    return bool(profile and profile.is_verified_practitioner)


def is_approved_assistant(user) -> bool:
    """True only for ASSISTANT accounts attached to a clinic and approved by it (PRD AUTH-8)."""
    if not (user and user.is_authenticated and user.role == 'ASSISTANT'):
        return False
    profile = getattr(user, 'assistant_profile', None)
    return bool(profile and profile.is_active)


def is_platform_admin(user) -> bool:
    return bool(user and user.is_authenticated and (user.is_staff or user.role == 'ADMIN'))


class IsDoctor(permissions.BasePermission):
    """Allows access strictly to verified doctor accounts."""
    message = "Access restricted to verified medical doctors. Your BM&DC registration is pending verification."

    def has_permission(self, request, view):
        return is_verified_doctor(request.user)


class IsClinicAssistant(permissions.BasePermission):
    """Allows access to clinic-approved chamber assistants or platform staff."""
    message = "Access restricted to clinic assistants approved by their clinic."

    def has_permission(self, request, view):
        return is_approved_assistant(request.user) or is_platform_admin(request.user)


class IsOwnerOrSharedDoctor(permissions.BasePermission):
    """
    Object-level permission allowing access to:
    1. The patient who owns the medical record.
    2. A doctor who has an active, non-expired ConsultationShare session for this patient.
    """
    message = "You do not have active clinical authorization to access this medical record."

    def has_permission(self, request, view):
        # Consultation shares are strictly read-only (PRD QR-1): doctors may never create,
        # edit, confirm, retry or delete a patient's records through shared access.
        if request.user and request.user.is_authenticated and request.user.role == 'DOCTOR':
            return request.method in permissions.SAFE_METHODS
        return True

    def has_object_permission(self, request, view, obj):
        if not request.user or not request.user.is_authenticated:
            return False

        # Identify target patient profile from object
        patient_profile = getattr(obj, 'patient', None)
        if not patient_profile and hasattr(obj, 'user'):
            patient_profile = getattr(obj.user, 'patient_profile', None)

        if not patient_profile:
            return False

        # 1. Patient self-access
        if request.user.role == 'PATIENT':
            return hasattr(request.user, 'patient_profile') and patient_profile == request.user.patient_profile

        # 2. Doctor access via active consultation handshake
        if request.user.role == 'DOCTOR':
            if request.method not in permissions.SAFE_METHODS or not is_verified_doctor(request.user):
                return False
            doctor_profile = request.user.doctor_profile

            has_active_share = ConsultationShare.objects.filter(
                patient=patient_profile,
                doctor=doctor_profile,
                is_active=True,
                expires_at__gt=timezone.now()
            ).exists()
            return has_active_share

        # 3. Superuser/Admin
        if request.user.is_staff or request.user.role == 'ADMIN':
            return True

        return False

