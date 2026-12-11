"""Temporary report links (T10.63, design P30): read-only, one report, expiring, revocable."""
import hashlib
import secrets
from datetime import timedelta

from django.http import FileResponse, Http404
from django.utils import timezone
from rest_framework import permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import MonthlyHealthReport, ReportShareLink
from apps.common.i18n import in_language_of, tr

ALLOWED_DAYS = (1, 3, 7)


def _hash(token):
    return hashlib.sha256(token.encode()).hexdigest()


def _link_json(link):
    now = timezone.now()
    state = 'REVOKED' if link.revoked_at else ('ACTIVE' if link.expires_at > now else 'EXPIRED')
    return {"id": str(link.id), "status": state, "created_at": link.created_at.isoformat(), "expires_at": link.expires_at.isoformat(),
            "revoked_at": link.revoked_at.isoformat() if link.revoked_at else None, "view_count": link.view_count,
            "last_viewed_at": link.last_viewed_at.isoformat() if link.last_viewed_at else None}


class ReportShareLinksView(APIView):
    """
    GET  /api/v1/reports/{id}/share-links/   this report's links
    POST /api/v1/reports/{id}/share-links/   {"expires_in_days": 1|3|7} -> the link (shown once)
    """
    permission_classes = [permissions.IsAuthenticated]

    def _report(self, request, pk):
        if not hasattr(request.user, 'patient_profile'):
            return None
        return MonthlyHealthReport.objects.filter(pk=pk, patient=request.user.patient_profile).first()

    def get(self, request, pk):
        report = self._report(request, pk)
        if report is None:
            return Response({"error": tr("Report not found.")}, status=status.HTTP_404_NOT_FOUND)
        return Response({"success": True, "data": [_link_json(link) for link in report.share_links.all()]})

    def post(self, request, pk):
        report = self._report(request, pk)
        if report is None:
            return Response({"error": tr("Report not found.")}, status=status.HTTP_404_NOT_FOUND)
        if not report.pdf_file:
            return Response({"error": tr("This report has no PDF yet.")}, status=status.HTTP_409_CONFLICT)
        try:
            days = int(request.data.get('expires_in_days', 7))
        except (TypeError, ValueError):
            days = 0
        if days not in ALLOWED_DAYS:
            return Response({"expires_in_days": [tr("Choose one of {0}.", ALLOWED_DAYS)]}, status=status.HTTP_400_BAD_REQUEST)
        token = secrets.token_urlsafe(32)
        link = ReportShareLink.objects.create(report=report, token_hash=_hash(token), expires_at=timezone.now() + timedelta(days=days))
        path = f"/api/v1/public/reports/{token}/"
        return Response({"success": True, "data": {**_link_json(link), "path": path, "url": request.build_absolute_uri(path)}},
                        status=status.HTTP_201_CREATED)


class RevokeReportShareLinkView(APIView):
    """POST /api/v1/reports/share-links/{link_id}/revoke/"""
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, link_id):
        link = ReportShareLink.objects.filter(pk=link_id, report__patient__user=request.user).first()
        if link is None:
            return Response({"error": tr("Link not found.")}, status=status.HTTP_404_NOT_FOUND)
        if not link.revoked_at:
            link.revoked_at = timezone.now()
            link.save(update_fields=['revoked_at'])
        return Response({"success": True, "data": _link_json(link)})


class PublicReportView(APIView):
    """
    GET /api/v1/public/reports/{token}/ — the shared report PDF for anyone holding a live link.
    Unknown, expired and revoked links all answer 404 alike. Not cached, not indexed.
    """
    permission_classes = [permissions.AllowAny]
    authentication_classes = []

    def get(self, request, token):
        link = ReportShareLink.objects.select_related('report__patient__user').filter(token_hash=_hash(token)).first()
        if link is None or link.revoked_at or link.expires_at <= timezone.now() or not link.report.pdf_file:
            raise Http404
        first_view = link.view_count == 0
        link.view_count += 1
        link.last_viewed_at = timezone.now()
        link.save(update_fields=['view_count', 'last_viewed_at'])
        if first_view:
            from apps.notifications.inbox import notify
            with in_language_of(link.report.patient.user):
                notify(link.report.patient.user, 'REPORT_VIEWED',
                       tr("Your shared report \"{0}\" was opened", link.report.report_title),
                       tr("Someone opened the temporary link you created. You can revoke it under Reports."), '/patient/reports')
        resp = FileResponse(link.report.pdf_file.open('rb'), content_type='application/pdf')
        resp['Content-Disposition'] = 'inline; filename="medivault-report.pdf"'
        resp['Cache-Control'] = 'no-store'
        resp['X-Robots-Tag'] = 'noindex, nofollow'
        resp['Referrer-Policy'] = 'no-referrer'
        return resp
