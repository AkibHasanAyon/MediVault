from rest_framework import viewsets, permissions, status
from rest_framework.decorators import action
from rest_framework.response import Response
from rest_framework.views import APIView
from django.utils import timezone
from datetime import timedelta

from .models import (
    BloodGlucoseLog,
    BloodPressureLog,
    WeightLog,
    SymptomNote,
    DangerAlert,
)
from .serializers import (
    BloodGlucoseLogSerializer,
    BloodPressureLogSerializer,
    WeightLogSerializer,
    SymptomNoteSerializer,
    DangerAlertSerializer,
)
from rest_framework.exceptions import PermissionDenied
from apps.common.permissions import IsPatient, IsOwnerOrSharedDoctor
from apps.common.params import uuid_param, date_param, scope_to_profile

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
            raise PermissionDenied("Only patients can record their own health logs.")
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
            "message": "Danger alert acknowledged by patient.",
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
            return Response({"error": "Only registered patients have health logs."}, status=status.HTTP_403_FORBIDDEN)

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

