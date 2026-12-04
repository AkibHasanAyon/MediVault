from rest_framework import permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import Clinic


class ClinicDirectoryView(APIView):
    """
    GET /api/v1/clinics/directory/

    Active clinics and the verified doctors who hold a chamber there, with session times.
    Used by patients to book an appointment. Contains no patient data.
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        clinics = (
            Clinic.objects.filter(is_active=True)
            .prefetch_related('doctor_associations__doctor__user')
            .order_by('name', 'branch')
        )
        data = []
        for clinic in clinics:
            doctors = [
                {
                    "doctor_profile_id": str(a.doctor_id),
                    "name": a.doctor.user.full_name,
                    "specialty": a.doctor.primary_specialty,
                    "chamber_number": a.chamber_number,
                    "session_days": a.session_days,
                    "session_start_time": a.session_start_time.strftime('%H:%M'),
                    "session_end_time": a.session_end_time.strftime('%H:%M'),
                }
                for a in clinic.doctor_associations.all()
                if a.doctor.is_verified_practitioner
            ]
            if doctors:
                data.append({
                    "id": str(clinic.id),
                    "name": clinic.name,
                    "branch": clinic.branch,
                    "address": clinic.address,
                    "doctors": sorted(doctors, key=lambda d: d["name"]),
                })
        return Response({"success": True, "data": data}, status=status.HTTP_200_OK)
