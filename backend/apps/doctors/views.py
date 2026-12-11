from rest_framework import permissions, status
from rest_framework.views import APIView
from rest_framework.response import Response

from apps.common.permissions import is_platform_admin, is_verified_doctor
from apps.sharing.services.scope import ShareScope, active_share_for
from .services.brief_service import DoctorBriefService
from apps.common.i18n import tr

class DoctorPatientBriefView(APIView):
    """
    10-Second Pre-Consultation Patient Summary.
    Delivers a sub-second cached synthesis of the patient's 90-day vital stability,
    active medication roster, danger alerts, and 3-bullet AI summary.
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, patient_id):
        # PRD QR-5 / PR8: a doctor sees a patient's clinical brief only while holding an
        # active consultation share granted by that patient (platform staff excepted).
        scope = None
        if not is_platform_admin(request.user):
            share = active_share_for(request.user.doctor_profile, patient_id) if is_verified_doctor(request.user) else None
            if share is None:
                return Response(
                    {"error": tr("No active consultation authorization for this patient. Ask the patient to share a consultation QR code.")},
                    status=status.HTTP_403_FORBIDDEN,
                )
            scope = ShareScope(share)  # the brief only covers what the patient chose to share

        force_refresh = request.query_params.get('refresh', 'false').lower() == 'true'
        brief = DoctorBriefService.get_patient_brief(patient_id=str(patient_id), force_refresh=force_refresh, scope=scope)

        if "error" in brief:
            return Response({"error": brief["error"]}, status=status.HTTP_404_NOT_FOUND)

        return Response({
            "success": True,
            "data": brief
        }, status=status.HTTP_200_OK)

