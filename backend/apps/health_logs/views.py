from rest_framework import viewsets, permissions, status
from rest_framework.decorators import action
from rest_framework.response import Response
from rest_framework.views import APIView
from django.utils import timezone
from datetime import timedelta

from .models import (
    PulseLog,
    BloodGlucoseLog,
    BloodPressureLog,
    WeightLog,
    SymptomNote,
    DangerAlert,
)
from .serializers import (
    PulseLogSerializer,
    BloodGlucoseLogSerializer,
    BloodPressureLogSerializer,
    WeightLogSerializer,
    SymptomNoteSerializer,
    DangerAlertSerializer,
)
from rest_framework.exceptions import PermissionDenied
from apps.common.permissions import IsPatient, IsOwnerOrSharedDoctor
from apps.common.params import uuid_param, date_param, scope_to_profile
from apps.common.i18n import in_language_of, tr

class BasePatientScopedViewSet(viewsets.ModelViewSet):
    """Base ViewSet ensuring data is scoped to the requesting patient and permitted family members."""
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        user = self.request.user
        if not hasattr(user, 'patient_profile'):
            return self.queryset.none()

        qs = self.queryset.filter(patient=user.patient_profile)
        if self.action == 'list':  # single-record actions must reach any profile on the account
            qs = scope_to_profile(qs, self.request)

        start_date = date_param(self.request, 'start_date')
        end_date = date_param(self.request, 'end_date')
        if start_date:
            qs = qs.filter(recorded_at__date__gte=start_date)
        if end_date:
            qs = qs.filter(recorded_at__date__lte=end_date)

        return qs

    def perform_create(self, serializer):
        # Vitals are patient-recorded data; other roles get a clear 403, not a 500.
        if not hasattr(self.request.user, 'patient_profile'):
            raise PermissionDenied(tr("Only patients can record their own health logs."))
        serializer.save(patient=self.request.user.patient_profile)


class BloodGlucoseViewSet(BasePatientScopedViewSet):
    queryset = BloodGlucoseLog.objects.select_related('patient', 'family_member').all()
    serializer_class = BloodGlucoseLogSerializer

    def get_queryset(self):
        qs = super().get_queryset()
        reading_type = self.request.query_params.get('reading_type')
        if reading_type:
            qs = qs.filter(reading_type=reading_type)
        return qs


class BloodPressureViewSet(BasePatientScopedViewSet):
    queryset = BloodPressureLog.objects.select_related('patient', 'family_member').all()
    serializer_class = BloodPressureLogSerializer


class WeightViewSet(BasePatientScopedViewSet):
    queryset = WeightLog.objects.select_related('patient', 'family_member').all()
    serializer_class = WeightLogSerializer


class PulseViewSet(BasePatientScopedViewSet):
    queryset = PulseLog.objects.select_related('patient', 'family_member').all()
    serializer_class = PulseLogSerializer


class SymptomNoteViewSet(BasePatientScopedViewSet):
    queryset = SymptomNote.objects.select_related('patient', 'family_member').all()
    serializer_class = SymptomNoteSerializer


class DangerAlertViewSet(viewsets.ReadOnlyModelViewSet):
    """Lists danger alerts with immediate safety instructions and acknowledgment action."""
    permission_classes = [permissions.IsAuthenticated]
    serializer_class = DangerAlertSerializer

    def get_queryset(self):
        user = self.request.user
        if not hasattr(user, 'patient_profile'):
            return DangerAlert.objects.none()

        qs = DangerAlert.objects.filter(patient=user.patient_profile)
        return scope_to_profile(qs, self.request) if self.action == 'list' else qs

    @action(detail=True, methods=['post'])
    def acknowledge(self, request, pk=None):
        alert = self.get_object()
        if not alert.is_acknowledged:
            # Keep the first acknowledgement: repeating the call must not rewrite the audit trail.
            alert.is_acknowledged = True
            alert.acknowledged_at = timezone.now()
            alert.acknowledged_by = request.user
            alert.save(update_fields=['is_acknowledged', 'acknowledged_at', 'acknowledged_by'])
        return Response({
            "success": True,
            "message": tr("Danger alert acknowledged by patient."),
            "data": DangerAlertSerializer(alert).data
        }, status=status.HTTP_200_OK)


class VitalsSummaryView(APIView):
    """
    Returns an aggregated overview of the patient's current vitals,
    latest readings, 7-day averages, and pending danger alerts.
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        user = request.user
        if not hasattr(user, 'patient_profile'):
            return Response({"error": tr("Only registered patients have health logs.")}, status=status.HTTP_403_FORBIDDEN)

        patient = user.patient_profile
        family_member_id = uuid_param(request, 'family_member_id')

        glucose_qs = BloodGlucoseLog.objects.filter(patient=patient)
        bp_qs = BloodPressureLog.objects.filter(patient=patient)
        weight_qs = WeightLog.objects.filter(patient=patient)
        alert_qs = DangerAlert.objects.filter(patient=patient, is_acknowledged=False)

        # Without a family_member_id the summary is the primary account holder's own; a child's or
        # parent's readings must never be averaged into it (PRD FAM-5).
        if family_member_id:
            glucose_qs = glucose_qs.filter(family_member_id=family_member_id)
            bp_qs = bp_qs.filter(family_member_id=family_member_id)
            weight_qs = weight_qs.filter(family_member_id=family_member_id)
            alert_qs = alert_qs.filter(family_member_id=family_member_id)
        else:
            glucose_qs = glucose_qs.filter(family_member__isnull=True)
            bp_qs = bp_qs.filter(family_member__isnull=True)
            weight_qs = weight_qs.filter(family_member__isnull=True)
            alert_qs = alert_qs.filter(family_member__isnull=True)

        latest_glucose = glucose_qs.order_by('-recorded_at').first()
        latest_bp = bp_qs.order_by('-recorded_at').first()
        latest_weight = weight_qs.order_by('-recorded_at').first()

        from django.db.models import Avg
        now = timezone.now()
        since = {days: now - timedelta(days=days) for days in (7, 30, 90)}

        def glucose_avg(days):
            avg = glucose_qs.filter(recorded_at__gte=since[days]).aggregate(avg=Avg('glucose_value_mmol'))['avg']
            return round(float(avg), 1) if avg is not None else None

        avg_glucose_7, avg_glucose_30, avg_glucose_90 = glucose_avg(7), glucose_avg(30), glucose_avg(90)

        bp_agg = bp_qs.filter(recorded_at__gte=since[90]).aggregate(avg_sys=Avg('systolic_mmHg'), avg_dia=Avg('diastolic_mmHg'))
        avg_systolic = int(round(float(bp_agg['avg_sys']))) if bp_agg['avg_sys'] is not None else None
        avg_diastolic = int(round(float(bp_agg['avg_dia']))) if bp_agg['avg_dia'] is not None else None

        # Danger counts come from the readings themselves (by when they were taken), so
        # acknowledging an alert never makes a dangerous reading disappear from the history.
        glucose_danger_30 = glucose_qs.filter(recorded_at__gte=since[30], is_danger=True).count()
        bp_crisis_30 = bp_qs.filter(recorded_at__gte=since[30], is_crisis=True).count()

        data = {
            "latest_glucose": BloodGlucoseLogSerializer(latest_glucose).data if latest_glucose else None,
            "seven_day_avg_glucose": avg_glucose_7,
            "latest_bp": BloodPressureLogSerializer(latest_bp).data if latest_bp else None,
            "latest_weight": WeightLogSerializer(latest_weight).data if latest_weight else None,
            "unacknowledged_danger_alerts_count": alert_qs.count(),
            "active_danger_alerts": DangerAlertSerializer(alert_qs[:5], many=True).data,
            "glucose": {
                "latest": BloodGlucoseLogSerializer(latest_glucose).data if latest_glucose else None,
                "avg_7_days": avg_glucose_7,
                "avg_30_days": avg_glucose_30,
                "avg_90_days": avg_glucose_90,
                "danger_count_30_days": glucose_danger_30,
            },
            "blood_pressure": {
                "latest": BloodPressureLogSerializer(latest_bp).data if latest_bp else None,
                "avg_systolic_90_days": avg_systolic,
                "avg_diastolic_90_days": avg_diastolic,
                "crisis_count_30_days": bp_crisis_30,
            },
            "weight": {
                "latest": WeightLogSerializer(latest_weight).data if latest_weight else None,
                "current_bmi": round(float(latest_weight.calculated_bmi), 1) if latest_weight and latest_weight.calculated_bmi else None,
            },
        }
        return Response({"success": True, "data": data}, status=status.HTTP_200_OK)


class AlertRangesView(APIView):
    """
    GET /api/v1/health-logs/alert-ranges/[?family_member_id=] — the warning and emergency ranges
    that apply to this person: universal defaults, or the personal ranges a doctor set (read-only).
    """
    permission_classes = [permissions.IsAuthenticated, IsPatient]

    def get(self, request):
        from apps.patients.models import FamilyMember
        from .ranges import effective, describe
        patient = request.user.patient_profile
        fm_id = uuid_param(request, 'family_member_id')
        if fm_id and not FamilyMember.objects.filter(id=fm_id, primary_account=patient).exists():
            return Response({"error": tr("Family profile not found.")}, status=status.HTTP_404_NOT_FOUND)
        return Response({"success": True, "data": describe(effective(patient, fm_id))})


class DoctorAlertRangesView(APIView):
    """
    GET / PUT / DELETE /api/v1/doctor/patients/{patient_id}/alert-ranges/
    A verified doctor reads or sets this patient's personal alert ranges ONLY while holding an
    active consultation share from them (during the visit). The share decides which profile
    (account holder or family member). PUT needs a reason; empty fields use the universal default;
    emergency levels can only be made more sensitive. DELETE returns to the universal ranges.
    """
    permission_classes = [permissions.IsAuthenticated]

    def _context(self, request, patient_id):
        from apps.common.permissions import is_verified_doctor
        from apps.sharing.services.scope import active_share_for, ShareScope
        if not is_verified_doctor(request.user):
            return None, Response({"error": tr("Only verified doctors can change alert ranges.")}, status=status.HTTP_403_FORBIDDEN)
        share = active_share_for(request.user.doctor_profile, patient_id)
        if share is None:
            return None, Response({"code": "NO_ACTIVE_CONSULTATION",
                                   "error": tr("Alert ranges can only be changed during a consultation, while the patient's QR share is active.")},
                                  status=status.HTTP_403_FORBIDDEN)
        return (share, ShareScope(share).family_member_id), None

    def _audit(self, request, share, summary):
        from apps.sharing.models import ShareAuditLog
        ShareAuditLog.objects.create(share=share, doctor=request.user.doctor_profile, action_summary=summary[:255],
                                     ip_address=request.META.get('REMOTE_ADDR'), user_agent=request.META.get('HTTP_USER_AGENT', '')[:500])

    def get(self, request, patient_id):
        from .ranges import effective, describe
        ctx, denied = self._context(request, patient_id)
        if denied:
            return denied
        share, fm_id = ctx
        return Response({"success": True, "data": describe(effective(share.patient, fm_id))})

    def put(self, request, patient_id):
        from django.db import transaction
        from apps.notifications.inbox import notify
        from .models import AlertRangeOverride
        from .ranges import effective, describe, clean_override
        ctx, denied = self._context(request, patient_id)
        if denied:
            return denied
        share, fm_id = ctx
        cleaned, errors = clean_override(request.data)
        reason = str(request.data.get('reason', '')).strip()
        if len(reason) < 5:
            errors['reason'] = [tr("Say why these ranges suit this patient (the patient sees this).")]
        if errors:
            return Response({"success": False, "errors": errors, "message": tr("Please check the ranges.")}, status=status.HTTP_400_BAD_REQUEST)
        doctor = request.user.doctor_profile
        with transaction.atomic():
            AlertRangeOverride.objects.filter(patient=share.patient, family_member_id=fm_id, is_active=True).update(is_active=False)
            if any(v is not None for v in cleaned.values()):
                AlertRangeOverride.objects.create(patient=share.patient, family_member_id=fm_id, set_by=doctor, reason=reason,
                                                  **{k: v for k, v in cleaned.items() if v is not None})
        eff = effective(share.patient, fm_id)
        member = eff['override'].family_member.full_name if eff['override'] and eff['override'].family_member else None
        self._audit(request, share, "Changed personal alert ranges" if eff["custom"] else "Reset alert ranges to general ranges")
        with in_language_of(share.patient.user):
            if not eff["custom"]:
                title = tr("{0} restored the general alert ranges", doctor.user.full_name)
            elif member:
                title = tr("{0} set personal alert ranges for {1}", doctor.user.full_name, member)
            else:
                title = tr("{0} set personal alert ranges", doctor.user.full_name)
            notify(share.patient.user, 'ALERT_RANGES', title,
                   tr("Reason: {0}. They apply to new readings.", reason), '/patient/alerts#ranges')
        return Response({"success": True, "data": describe(eff)})

    def delete(self, request, patient_id):
        from apps.notifications.inbox import notify
        from .models import AlertRangeOverride
        from .ranges import effective, describe
        ctx, denied = self._context(request, patient_id)
        if denied:
            return denied
        share, fm_id = ctx
        changed = AlertRangeOverride.objects.filter(patient=share.patient, family_member_id=fm_id, is_active=True).update(is_active=False)
        if changed:
            self._audit(request, share, "Reset alert ranges to general ranges")
            with in_language_of(share.patient.user):
                notify(share.patient.user, 'ALERT_RANGES',
                       tr("{0} restored the general alert ranges", request.user.doctor_profile.user.full_name),
                       tr("They apply to new readings."), '/patient/alerts#ranges')
        return Response({"success": True, "data": describe(effective(share.patient, fm_id))})
