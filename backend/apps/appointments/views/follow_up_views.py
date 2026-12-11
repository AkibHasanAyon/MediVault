from rest_framework import permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.common.permissions import is_verified_doctor
from apps.appointments.services.follow_ups import follow_ups_due_for_doctor, follow_ups_for_patient
from apps.common.i18n import tr


class PatientFollowUpsView(APIView):
    """GET /api/v1/appointments/follow-ups/ — the patient's open follow-ups (design P23)."""
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        if not hasattr(request.user, 'patient_profile'):
            return Response({"error": tr("Only patients have follow-ups here.")}, status=status.HTTP_403_FORBIDDEN)
        return Response({"success": True, "data": follow_ups_for_patient(request.user.patient_profile)})


class DoctorFollowUpsDueView(APIView):
    """GET /api/v1/doctor/follow-ups/ — this doctor's patients due or overdue for follow-up (design D12)."""
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        if not is_verified_doctor(request.user):
            return Response({"error": tr("Access restricted to verified medical doctors.")}, status=status.HTTP_403_FORBIDDEN)
        try:
            within = max(0, min(int(request.query_params.get('within_days', 7)), 90))
        except ValueError:
            within = 7
        return Response({"success": True, "within_days": within,
                         "data": follow_ups_due_for_doctor(request.user.doctor_profile, within)})
