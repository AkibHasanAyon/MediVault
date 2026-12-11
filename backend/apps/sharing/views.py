import ipaddress
import logging
from django.conf import settings
from django.db import transaction
from rest_framework import viewsets, permissions, status
from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework.decorators import action
from django.utils import timezone

from .models import ConsultationShare, ShareAuditLog
from .serializers import (
    GenerateQRInputSerializer,
    ConsultationShareSerializer,
    ShareAuditLogSerializer,
    DoctorScanQRInputSerializer,
)
from .services.qr_service import QRSharingService
from .services.audit_service import AuditService
from .services.scope import ShareScope
from apps.common.permissions import is_verified_doctor
from apps.doctors.services.brief_service import DoctorBriefService
from apps.documents.models import MedicalDocument
from apps.medications.models import Medication
from apps.documents.serializers import MedicalDocumentTimelineSerializer
from apps.medications.serializers import MedicationSerializer
from apps.common.i18n import tr

logger = logging.getLogger('medivault.sharing')

SCAN_FAILURE_MESSAGES = {
    QRSharingService.TOKEN_INVALID: "This is not a valid MediVault consultation QR code. Please ask the patient to show their QR code again.",
    QRSharingService.TOKEN_EXPIRED: "This consultation QR code has expired. Please ask the patient to generate a fresh code.",
    QRSharingService.TOKEN_REVOKED: "The patient has revoked this consultation QR code. Please ask the patient for a new code if they want to share.",
}

def get_client_ip(request):
    """
    Client IP for the audit trail (QR-7). X-Forwarded-For is client-controlled, so it is only
    trusted for the hops added by our own reverse proxies (settings.NUM_PROXIES; nginx = 1).
    Returns None rather than storing an unparseable value.
    """
    ip = request.META.get('REMOTE_ADDR')
    num_proxies = getattr(settings, 'NUM_PROXIES', 0)
    xff = request.META.get('HTTP_X_FORWARDED_FOR')
    if num_proxies and xff:
        hops = [h.strip() for h in xff.split(',') if h.strip()]
        if len(hops) >= num_proxies:
            ip = hops[-num_proxies]
    try:
        return str(ipaddress.ip_address(ip)) if ip else None
    except ValueError:
        return None


class GenerateQRView(APIView):
    """
    POST /api/v1/sharing/qr/generate/
    Patient generates an ephemeral 30-minute QR code with scoped data permissions.
    """
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        user = request.user
        if not hasattr(user, 'patient_profile'):
            return Response({"error": tr("Only registered patients can generate consultation QR shares.")}, status=status.HTTP_403_FORBIDDEN)

        serializer = GenerateQRInputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        patient = user.patient_profile

        # Scope is stored as JSON: ids must be strings, and must belong to this patient (PR2, FAM-5).
        family_member_id = data.get('family_member_id')
        if family_member_id and not patient.family_members.filter(id=family_member_id).exists():
            return Response({"family_member_id": [tr("Family member not found on your account.")]}, status=status.HTTP_400_BAD_REQUEST)

        doc_ids = [str(d) for d in data.get('specific_document_ids') or []]
        if doc_ids:
            owned = MedicalDocument.objects.filter(
                patient=patient, id__in=doc_ids, family_member_id=family_member_id
            ).values_list('id', flat=True)
            missing = set(doc_ids) - {str(i) for i in owned}
            if missing:
                return Response(
                    {"specific_document_ids": [tr("Not found for the selected profile: {0}", sorted(missing))]},
                    status=status.HTTP_400_BAD_REQUEST,
                )

        scope = {
            "all_documents": data['all_documents'] and not doc_ids,
            "specific_document_ids": doc_ids,
            "vitals_90d": data['vitals_90d'],
            "active_medications": data['active_medications'],
            "family_member_id": str(family_member_id) if family_member_id else None,
        }

        share_result = QRSharingService.generate_qr_share(
            patient=user.patient_profile,
            scope=scope
        )

        return Response({
            "success": True,
            "message": tr("30-minute ephemeral consultation QR successfully generated."),
            "data": share_result
        }, status=status.HTTP_201_CREATED)



def _scan_subject(patient, scope):
    """
    Who the doctor is about to treat. For a family profile's pass this is that person — their
    name, age and blood group — not the account holder's (allergies are only kept for holders).
    """
    from apps.patients.models import FamilyMember
    from django.utils import timezone as tz

    def age(dob):
        if not dob:
            return None
        t = tz.localdate()
        return t.year - dob.year - ((t.month, t.day) < (dob.month, dob.day))

    fm = None
    fm_id = (scope or {}).get('family_member_id')
    if fm_id:
        fm = FamilyMember.objects.filter(id=fm_id, primary_account=patient).first()
    if fm:
        return {
            "id": str(patient.id),
            "name": fm.full_name,
            "phone": patient.user.phone_number,
            "family_member": {"id": str(fm.id), "name": fm.full_name, "relationship": fm.get_relationship_display()},
            "account_holder_name": patient.user.full_name,
            "age": age(fm.date_of_birth),
            "gender": fm.gender,
            "blood_group": fm.blood_group,
            "known_allergies": None,
            "height_cm": None,
        }
    return {
        "id": str(patient.id),
        "name": patient.user.full_name,
        "phone": patient.user.phone_number,
        "family_member": None,
        "account_holder_name": None,
        "age": age(patient.date_of_birth),
        "gender": patient.gender,
        "blood_group": patient.blood_group,
        "known_allergies": patient.known_allergies,
        "height_cm": float(patient.height_cm) if patient.height_cm else None,
    }


class DoctorScanQRView(APIView):
    """
    POST /api/v1/sharing/scan/
    POST /api/v1/doctor/consultation/scan-qr/
    Doctor scans patient QR code. Validates token, binds handshake, logs audit trail,
    and unlocks scoped clinical records and the 10-second brief.
    """
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        user = request.user
        if not is_verified_doctor(user):
            return Response({
                "code": "DOCTOR_NOT_AUTHORIZED",
                "error": tr("Only verified doctors can scan patient consultation QR codes."),
            }, status=status.HTTP_403_FORBIDDEN)

        serializer = DoctorScanQRInputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        raw_token = serializer.validated_data['token']

        doctor = user.doctor_profile

        with transaction.atomic():
            share = QRSharingService.validate_token(raw_token, for_update=True)
            if not share:
                reason = QRSharingService.token_failure_reason(raw_token)
                return Response({"code": reason, "error": SCAN_FAILURE_MESSAGES[reason]}, status=status.HTTP_403_FORBIDDEN)

            # A share binds to the FIRST doctor who scans it (QR-3). Another doctor presenting the
            # same (e.g. photographed) code is refused instead of silently taking the session over.
            if share.doctor_id and share.doctor_id != doctor.id:
                logger.warning("Rejected scan of share %s by doctor %s: already bound to %s", share.id, doctor.id, share.doctor_id)
                return Response({
                    "code": "SHARE_BOUND_TO_OTHER_DOCTOR",
                    "error": tr("This consultation QR code is already in use by another doctor. Ask the patient to generate a new code.")
                }, status=status.HTTP_403_FORBIDDEN)

            if share.doctor_id is None:
                share.doctor = doctor
                share.save(update_fields=['doctor'])

            share_scope = ShareScope(share)
            docs_qs = share_scope.filter_documents(MedicalDocument.objects.all()).order_by('-document_date')[:20]
            released_docs = list(docs_qs)

            AuditService.log_access(
                share=share,
                doctor=doctor,
                ip_address=get_client_ip(request),
                user_agent=request.META.get('HTTP_USER_AGENT', ''),
                action_summary="Authorized consultation access via QR scan",
                accessed_document_ids=[d.id for d in released_docs],
            )

        patient = share.patient
        scope = share.permitted_scope or {}

        # 1. 10-Second Doctor Brief — computed only from what the patient chose to share
        brief_data = DoctorBriefService.get_patient_brief(str(patient.id), scope=share_scope)

        # 2. Scoped Documents
        documents_data = MedicalDocumentTimelineSerializer(released_docs, many=True).data

        # 3. Scoped Medications
        meds_qs = share_scope.filter_medications(Medication.objects.filter(is_active=True))
        meds_data = MedicationSerializer(meds_qs, many=True).data

        return Response({
            "success": True,
            "message": tr("Consultation handshake authorized."),
            "data": {
                "share_id": str(share.id),
                "expires_at": share.expires_at.isoformat(),
                "patient": _scan_subject(patient, scope),
                "ten_second_brief": brief_data,
                "permitted_documents": documents_data,
                "active_medications": meds_data,
                "permitted_scope": scope,
            }
        }, status=status.HTTP_200_OK)


class RevokeQRShareView(APIView):
    """
    POST/DELETE /api/v1/sharing/{id}/revoke/
    Patient revokes active doctor consultation access immediately.
    """
    permission_classes = [permissions.IsAuthenticated]

    def _revoke(self, request, share_id):
        user = request.user
        if not hasattr(user, 'patient_profile'):
            return Response({"error": tr("Only the owning patient can revoke a share.")}, status=status.HTTP_403_FORBIDDEN)

        share = ConsultationShare.objects.filter(id=share_id, patient=user.patient_profile).first()
        if not share:
            return Response({"error": tr("Consultation share not found or already terminated.")}, status=status.HTTP_404_NOT_FOUND)

        QRSharingService.revoke_share(share)

        return Response({
            "success": True,
            "message": tr("Consultation session revoked immediately. Doctor access has been terminated.")
        }, status=status.HTTP_200_OK)

    def post(self, request, share_id):
        return self._revoke(request, share_id)

    def delete(self, request, share_id):
        return self._revoke(request, share_id)


class ConsultationShareViewSet(viewsets.ReadOnlyModelViewSet):
    """
    Patient view of their active and historical consultation shares.
    """
    permission_classes = [permissions.IsAuthenticated]
    serializer_class = ConsultationShareSerializer

    def get_queryset(self):
        user = self.request.user
        if hasattr(user, 'patient_profile'):
            return ConsultationShare.objects.filter(patient=user.patient_profile).select_related('doctor__user', 'patient__user').prefetch_related('audit_logs__doctor__user')
        elif hasattr(user, 'doctor_profile'):
            return ConsultationShare.objects.filter(doctor=user.doctor_profile).prefetch_related('audit_logs')
        return ConsultationShare.objects.none()

    @action(detail=False, methods=['get'], url_path='active')
    def active_shares(self, request):
        user = request.user
        if not hasattr(user, 'patient_profile'):
            return Response({"error": tr("Only patients have active consultation shares.")}, status=status.HTTP_403_FORBIDDEN)

        qs = self.get_queryset().filter(is_active=True, expires_at__gt=timezone.now())
        return Response({
            "success": True,
            "count": qs.count(),
            "data": ConsultationShareSerializer(qs, many=True).data
        }, status=status.HTTP_200_OK)

