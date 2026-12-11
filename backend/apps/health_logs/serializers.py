import re
from datetime import timedelta
from decimal import Decimal
from django.utils import timezone
from rest_framework import serializers

from .models import (
    PulseLog,
    BloodGlucoseLog,
    BloodPressureLog,
    WeightLog,
    SymptomNote,
    DangerAlert,
)
from .validators import validate_glucose_value
from apps.patients.models import FamilyMember
from apps.common.i18n import tr


def _ranges_for(serializer, obj):
    """Personal ranges for this reading's person, looked up once per serializer call."""
    from .ranges import effective
    cache = serializer.context.setdefault('_alert_ranges', {}) if hasattr(serializer, 'context') else {}
    key = (obj.patient_id, obj.family_member_id)
    if key not in cache:
        cache[key] = effective(obj.patient, obj.family_member_id)
    return cache[key]


def _assessment(serializer, obj, compute):
    cache = serializer.context.setdefault('_assessments', {}) if hasattr(serializer, 'context') else {}
    key = (type(obj).__name__, obj.pk)
    if key not in cache:
        cache[key] = compute(_ranges_for(serializer, obj))
    return cache[key]

class RecordedAtMixin:
    """Shared check for the user-supplied time of a reading (T10.32)."""
    FUTURE_TOLERANCE = timedelta(minutes=5)
    MAX_AGE = timedelta(days=366)

    def validate_recorded_at(self, value):
        now = timezone.now()
        if value > now + self.FUTURE_TOLERANCE:
            raise serializers.ValidationError(tr("A reading cannot be dated in the future."))
        if value < now - self.MAX_AGE:
            raise serializers.ValidationError(tr("Readings older than one year cannot be added here."))
        return value


class BloodGlucoseLogSerializer(RecordedAtMixin, serializers.ModelSerializer):
    recorded_at = serializers.DateTimeField(required=False, default=timezone.now)
    glucose_value_mmol = serializers.DecimalField(
        max_digits=4,
        decimal_places=1,
        required=False,
        help_text="Glucose value in mmol/L"
    )
    # Optional input in mg/dL that auto-converts to mmol/L (mg/dL / 18.0182)
    glucose_value_mgdl = serializers.DecimalField(
        max_digits=5,
        decimal_places=1,
        required=False,
        write_only=True,
        help_text="Optional reading in mg/dL (auto-converts to mmol/L)"
    )
    # Generic aliases for frontend flexibility
    glucose_value = serializers.DecimalField(
        max_digits=5,
        decimal_places=1,
        required=False,
        write_only=True,
        help_text="Generic glucose value input"
    )
    unit = serializers.CharField(required=False, write_only=True, default='mmol')
    context = serializers.CharField(required=False, write_only=True)
    family_member_name = serializers.CharField(source='family_member.full_name', read_only=True)
    clinical_assessment = serializers.SerializerMethodField()
    is_out_of_range = serializers.SerializerMethodField()
    warning_message = serializers.SerializerMethodField()
    recommendation = serializers.SerializerMethodField()

    class Meta:
        model = BloodGlucoseLog
        fields = [
            'id',
            'patient',
            'family_member',
            'family_member_name',
            'glucose_value',
            'unit',
            'context',
            'glucose_value_mmol',
            'glucose_value_mgdl',
            'reading_type',
            'recorded_at',
            'notes',
            'is_danger',
            'is_out_of_range',
            'warning_message',
            'recommendation',
            'clinical_assessment',
            'created_at',
        ]
        read_only_fields = ['id', 'patient', 'is_danger', 'is_out_of_range', 'warning_message', 'recommendation', 'clinical_assessment', 'created_at']

    def get_clinical_assessment(self, obj) -> dict:
        from .alert_engine import DangerAlertEngine
        return _assessment(self, obj, lambda eff: DangerAlertEngine.assess_glucose(obj.glucose_value_mmol, obj.reading_type, eff))

    def get_is_out_of_range(self, obj) -> bool:
        return self.get_clinical_assessment(obj).get("is_out_of_range", False)

    def get_warning_message(self, obj) -> str:
        return self.get_clinical_assessment(obj).get("warning_message", "")

    def get_recommendation(self, obj) -> str:
        return self.get_clinical_assessment(obj).get("recommendation", "")

    # Accepted spellings for the generic `unit` field, normalised to lowercase letters only
    # ('mg/dL', 'MG_DL', 'mg dl' -> 'mgdl'; 'mmol/L' -> 'mmoll').
    MMOL_UNITS = {'mmol', 'mmoll'}
    MGDL_UNITS = {'mgdl', 'mg'}

    def validate(self, attrs):
        # Handle generic 'glucose_value' and 'unit'. An unrecognised unit is rejected rather
        # than assumed: storing 50 mg/dL as 50 mmol/L would invert a hypo into a hyper alert.
        generic_val = attrs.pop('glucose_value', None)
        raw_unit = attrs.pop('unit', 'mmol') or 'mmol'
        unit = re.sub(r'[^a-z]', '', str(raw_unit).lower())
        if generic_val is not None:
            if unit in self.MGDL_UNITS:
                attrs['glucose_value_mgdl'] = generic_val
            elif unit in self.MMOL_UNITS:
                attrs['glucose_value_mmol'] = generic_val
            else:
                raise serializers.ValidationError({"unit": tr("Unsupported glucose unit '{0}'. Use 'mmol/L' or 'mg/dL'.", raw_unit)})

        # Handle generic 'context' -> 'reading_type'
        context_val = attrs.pop('context', None)
        if context_val and not attrs.get('reading_type'):
            attrs['reading_type'] = context_val.upper()

        # Auto-convert mg/dL to mmol/L if mmol is omitted but mg/dL is passed
        mgdl = attrs.pop('glucose_value_mgdl', None)
        if 'glucose_value_mmol' not in attrs and mgdl is not None:
            attrs['glucose_value_mmol'] = (Decimal(mgdl) / Decimal('18.0182')).quantize(Decimal('0.1'))

        # A partial update (e.g. editing only notes) may omit the value.
        if 'glucose_value_mmol' not in attrs and not self.partial:
            raise serializers.ValidationError({"glucose_value_mmol": tr("Glucose value is required (either in mmol/L or mg/dL).")})

        val = attrs.get('glucose_value_mmol')
        if val is not None:
            from django.core.exceptions import ValidationError as DjangoValidationError
            try:
                validate_glucose_value(val)
            except DjangoValidationError as exc:
                raise serializers.ValidationError({"glucose_value_mmol": exc.message})

        if not attrs.get('recorded_at'):
            attrs['recorded_at'] = timezone.now()

        # Check family member ownership if provided
        request = self.context.get('request')
        if request and hasattr(request.user, 'patient_profile'):
            family_member = attrs.get('family_member')
            if family_member and family_member.primary_account != request.user.patient_profile:
                raise serializers.ValidationError({"family_member": tr("Selected family member does not belong to your account.")})

        return attrs

    def create(self, validated_data):
        request = self.context.get('request')
        if request and hasattr(request.user, 'patient_profile'):
            validated_data['patient'] = request.user.patient_profile
        return super().create(validated_data)


class BloodPressureLogSerializer(RecordedAtMixin, serializers.ModelSerializer):
    recorded_at = serializers.DateTimeField(required=False, default=timezone.now)
    family_member_name = serializers.CharField(source='family_member.full_name', read_only=True)
    bp_stage = serializers.SerializerMethodField()
    clinical_assessment = serializers.SerializerMethodField()
    is_out_of_range = serializers.SerializerMethodField()
    warning_message = serializers.SerializerMethodField()
    recommendation = serializers.SerializerMethodField()

    class Meta:
        model = BloodPressureLog
        fields = [
            'id',
            'patient',
            'family_member',
            'family_member_name',
            'systolic_mmHg',
            'diastolic_mmHg',
            'pulse_bpm',
            'recorded_at',
            'notes',
            'is_crisis',
            'bp_stage',
            'is_out_of_range',
            'warning_message',
            'recommendation',
            'clinical_assessment',
            'created_at',
        ]
        read_only_fields = ['id', 'patient', 'is_crisis', 'bp_stage', 'is_out_of_range', 'warning_message', 'recommendation', 'clinical_assessment', 'created_at']

    def get_bp_stage(self, obj) -> str:
        sys = obj.systolic_mmHg
        dia = obj.diastolic_mmHg

        if sys > 180 or dia > 120:
            return "HYPERTENSIVE_CRISIS"
        if sys >= 140 or dia >= 90:
            return "STAGE_2_HYPERTENSION"
        if sys < 90 or dia < 60:
            return "HYPOTENSION"
        if sys <= 120 and dia <= 80:
            return "NORMAL"
        if (120 < sys <= 129) and dia <= 80:
            return "ELEVATED"
        if (130 <= sys <= 139) or (80 < dia <= 89):
            return "STAGE_1_HYPERTENSION"
        return "NORMAL"

    def get_clinical_assessment(self, obj) -> dict:
        from .alert_engine import DangerAlertEngine
        return _assessment(self, obj, lambda eff: DangerAlertEngine.assess_blood_pressure(obj.systolic_mmHg, obj.diastolic_mmHg, obj.pulse_bpm, eff))

    def get_is_out_of_range(self, obj) -> bool:
        return self.get_clinical_assessment(obj).get("is_out_of_range", False)

    def get_warning_message(self, obj) -> str:
        return self.get_clinical_assessment(obj).get("warning_message", "")

    def get_recommendation(self, obj) -> str:
        return self.get_clinical_assessment(obj).get("recommendation", "")

    def validate(self, attrs):
        if not attrs.get('recorded_at'):
            attrs['recorded_at'] = timezone.now()

        request = self.context.get('request')
        if request and hasattr(request.user, 'patient_profile'):
            family_member = attrs.get('family_member')
            if family_member and family_member.primary_account != request.user.patient_profile:
                raise serializers.ValidationError({"family_member": tr("Selected family member does not belong to your account.")})

        return attrs

    def create(self, validated_data):
        request = self.context.get('request')
        if request and hasattr(request.user, 'patient_profile'):
            validated_data['patient'] = request.user.patient_profile
        return super().create(validated_data)


class WeightLogSerializer(RecordedAtMixin, serializers.ModelSerializer):
    height_cm = serializers.DecimalField(max_digits=5, decimal_places=2, required=False)
    bmi = serializers.DecimalField(source='calculated_bmi', max_digits=4, decimal_places=1, read_only=True)
    bmi_category = serializers.SerializerMethodField()
    recorded_at = serializers.DateTimeField(required=False, default=timezone.now)
    family_member_name = serializers.CharField(source='family_member.full_name', read_only=True)

    class Meta:
        model = WeightLog
        fields = [
            'id',
            'patient',
            'family_member',
            'family_member_name',
            'weight_kg',
            'height_cm',
            'calculated_bmi',
            'bmi',
            'bmi_category',
            'recorded_at',
            'notes',
            'created_at',
        ]
        read_only_fields = ['id', 'patient', 'calculated_bmi', 'bmi', 'bmi_category', 'created_at']

    def get_bmi_category(self, obj):
        bmi = obj.calculated_bmi
        if not bmi:
            return None
        if bmi < Decimal('18.5'):
            return "Underweight"
        elif bmi < Decimal('25.0'):
            return "Normal"
        elif bmi < Decimal('30.0'):
            return "Overweight"
        return "Obese"

    def to_representation(self, instance):
        ret = super().to_representation(instance)
        if instance.patient and instance.patient.height_cm:
            ret['height_cm'] = float(instance.patient.height_cm)
        return ret

    def validate(self, attrs):
        if not attrs.get('recorded_at'):
            attrs['recorded_at'] = timezone.now()

        request = self.context.get('request')
        if request and hasattr(request.user, 'patient_profile'):
            family_member = attrs.get('family_member')
            if family_member and family_member.primary_account != request.user.patient_profile:
                raise serializers.ValidationError({"family_member": tr("Selected family member does not belong to your account.")})

        return attrs

    def create(self, validated_data):
        height_cm = validated_data.pop('height_cm', None)
        request = self.context.get('request')
        if request and hasattr(request.user, 'patient_profile'):
            patient = request.user.patient_profile
            validated_data['patient'] = patient
            if height_cm and Decimal(str(height_cm)) > 0:
                patient.height_cm = Decimal(str(height_cm))
                patient.save(update_fields=['height_cm'])

            effective_height = height_cm or patient.height_cm
            if effective_height and Decimal(str(effective_height)) > 0:
                height_m = Decimal(str(effective_height)) / Decimal('100.0')
                bmi = Decimal(str(validated_data['weight_kg'])) / (height_m * height_m)
                validated_data['calculated_bmi'] = bmi.quantize(Decimal('0.1'))

        return super().create(validated_data)


class SymptomNoteSerializer(RecordedAtMixin, serializers.ModelSerializer):
    recorded_at = serializers.DateTimeField(required=False, default=timezone.now)
    family_member_name = serializers.CharField(source='family_member.full_name', read_only=True)

    class Meta:
        model = SymptomNote
        fields = [
            'id',
            'patient',
            'family_member',
            'family_member_name',
            'symptom_tags',
            'severity',
            'notes',
            'onset_time',
            'recorded_at',
            'created_at',
        ]
        read_only_fields = ['id', 'patient', 'created_at']

    def validate(self, attrs):
        if not attrs.get('recorded_at'):
            attrs['recorded_at'] = timezone.now()

        request = self.context.get('request')
        if request and hasattr(request.user, 'patient_profile'):
            family_member = attrs.get('family_member')
            if family_member and family_member.primary_account != request.user.patient_profile:
                raise serializers.ValidationError({"family_member": tr("Selected family member does not belong to your account.")})

        return attrs

    def create(self, validated_data):
        request = self.context.get('request')
        if request and hasattr(request.user, 'patient_profile'):
            validated_data['patient'] = request.user.patient_profile
        return super().create(validated_data)


class DangerAlertSerializer(serializers.ModelSerializer):
    family_member_name = serializers.CharField(source='family_member.full_name', read_only=True)
    # The rule that fired, e.g. "Hypoglycemia (<3.9 mmol/L)", so the patient sees why (PRD ALR-2).
    threshold_rule = serializers.CharField(source='get_alert_type_display', read_only=True)
    acknowledged_by_name = serializers.CharField(source='acknowledged_by.full_name', read_only=True, default=None)

    class Meta:
        model = DangerAlert
        fields = [
            'id',
            'patient',
            'family_member',
            'family_member_name',
            'alert_type',
            'threshold_rule',
            'trigger_value',
            'instruction_text',
            'is_acknowledged',
            'acknowledged_at',
            'acknowledged_by_name',
            'notification_dispatched',
            'created_at',
        ]
        read_only_fields = [
            'id',
            'patient',
            'family_member',
            'alert_type',
            'trigger_value',
            'instruction_text',
            'notification_dispatched',
            'created_at',
        ]


class PulseLogSerializer(RecordedAtMixin, serializers.ModelSerializer):
    recorded_at = serializers.DateTimeField(required=False, default=timezone.now)
    family_member_name = serializers.CharField(source='family_member.full_name', read_only=True)
    assessment = serializers.SerializerMethodField()

    class Meta:
        model = PulseLog
        fields = ['id', 'patient', 'family_member', 'family_member_name', 'pulse_bpm', 'at_rest', 'recorded_at', 'notes',
                  'assessment', 'created_at']
        read_only_fields = ['id', 'patient', 'assessment', 'created_at']

    def get_assessment(self, obj) -> dict:
        """General resting heart-rate guidance (50–100 bpm); not a diagnosis."""
        bpm = obj.pulse_bpm
        if bpm < 50:
            return {"status": "LOW", "message": tr("{0} bpm is slow for a resting heart rate. If you feel faint or dizzy, contact your doctor.", bpm)}
        if bpm > 100:
            if obj.at_rest:
                return {"status": "HIGH", "message": tr("{0} bpm is fast for a resting heart rate.", bpm)}
            return {"status": "HIGH", "message": tr(
                "{0} bpm is fast for a resting heart rate. If you were active just before, rest 5 minutes and measure again.", bpm)}
        return {"status": "NORMAL", "message": tr("{0} bpm is within the usual resting range (50–100).", bpm)}

    def validate(self, attrs):
        request = self.context.get('request')
        fm = attrs.get('family_member')
        if fm and request and hasattr(request.user, 'patient_profile') and fm.primary_account != request.user.patient_profile:
            raise serializers.ValidationError({"family_member": tr("Selected family member does not belong to your account.")})
        return attrs
