from datetime import timedelta

from django.http import HttpResponse
from django.utils import timezone
from rest_framework import permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.common.permissions import is_verified_doctor
from apps.common.i18n import tr


class DoctorPatientReportView(APIView):
    """
    POST /api/v1/doctor/patients/{patient_id}/report/ {"start_date", "end_date"} -> PDF (design D13).
    Only during a consultation, only from what the pass shares; recorded in the patient's access log.
    """
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, patient_id):
        from datetime import datetime
        from apps.sharing.models import ShareAuditLog
        from apps.sharing.services.scope import active_share_for
        from .services.patient_report import build_doctor_report
        if not is_verified_doctor(request.user):
            return Response({"error": tr("Only verified doctors can build patient reports.")}, status=status.HTTP_403_FORBIDDEN)
        doctor = request.user.doctor_profile
        share = active_share_for(doctor, patient_id)
        if share is None:
            return Response({"code": "NO_ACTIVE_CONSULTATION", "error": tr("Reports can only be built during a consultation (active QR pass).")},
                            status=status.HTTP_403_FORBIDDEN)
        today = timezone.localdate()
        try:
            start = datetime.strptime(str(request.data.get('start_date') or (today - timedelta(days=89))), '%Y-%m-%d').date()
            end = datetime.strptime(str(request.data.get('end_date') or today), '%Y-%m-%d').date()
        except ValueError:
            return Response({"error": tr("Dates must be YYYY-MM-DD.")}, status=status.HTTP_400_BAD_REQUEST)
        if start > end or end > today or (end - start).days > 365:
            return Response({"error": tr("Choose a period of up to one year that does not end in the future.")}, status=status.HTTP_400_BAD_REQUEST)
        pdf, summary = build_doctor_report(share, doctor, start, end)
        ShareAuditLog.objects.create(share=share, doctor=doctor, action_summary=f"Built a patient report ({start} to {end})",
                                     ip_address=request.META.get('REMOTE_ADDR'), user_agent=request.META.get('HTTP_USER_AGENT', '')[:500])
        resp = HttpResponse(pdf, content_type='application/pdf')
        resp['Content-Disposition'] = f'attachment; filename="patient-report-{start}-to-{end}.pdf"'
        resp['Cache-Control'] = 'no-store'
        return resp
