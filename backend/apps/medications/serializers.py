from rest_framework import serializers
from django.utils import timezone
from .models import Medication, MedicationReminder, MedicationAdherence
from .services.schedule_builder import ScheduleBuilder
from apps.common.i18n import tr

class MedicationReminderSerializer(serializers.ModelSerializer):
    class Meta:
        model = MedicationReminder
        fields = ['id', 'reminder_time', 'label', 'is_enabled']


class MedicationSerializer(serializers.ModelSerializer):
    reminders = MedicationReminderSerializer(many=True, read_only=True)
    family_member_name = serializers.CharField(source='family_member.full_name', read_only=True)
    refill_days_remaining = serializers.SerializerMethodField()
    refill_alert = serializers.SerializerMethodField()

    def get_refill_days_remaining(self, obj):
        from .services.adherence import AdherenceEngine
        return AdherenceEngine.refill_days_remaining(obj)

    supply_tracked = serializers.SerializerMethodField()
    refill_runs_out_on = serializers.SerializerMethodField()

    def get_supply_tracked(self, obj) -> bool:
        return obj.supply_updated_at is not None

    def get_refill_runs_out_on(self, obj):
        from datetime import timedelta
        from django.utils import timezone
        from .services.adherence import AdherenceEngine
        days = AdherenceEngine.refill_days_remaining(obj)
        return str(timezone.localdate() + timedelta(days=days)) if days is not None else None

    def get_refill_alert(self, obj) -> bool:
        from .services.adherence import AdherenceEngine
        days = AdherenceEngine.refill_days_remaining(obj)
        return days is not None and days <= AdherenceEngine.REFILL_ALERT_DAYS

    class Meta:
        model = Medication
        fields = [
            'id',
            'patient',
            'family_member',
            'family_member_name',
            'name',
            'generic_name',
            'strength',
            'dosage_pattern',
            'is_active',
            'start_date',
            'end_date',
            'refill_remaining_doses',
            'supply_tracked',
            'supply_updated_at',
            'refill_days_remaining',
            'refill_runs_out_on',
            'refill_alert',
            'source_prescription',
            'source_document',
            'provenance',
            'review_status',
            'reminders',
            'created_at',
        ]
        # Provenance and source links are system-assigned (PRD PR1); clients must not forge
        # "clinician authored" or link another patient's prescription/document.
        read_only_fields = [
            'id', 'patient', 'created_at', 'source_prescription', 'source_document',
            'provenance', 'review_status',
        ]

    def validate(self, attrs):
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
        # A dose count sent by the patient is a real supply: start tracking it (T10.28).
        if 'refill_remaining_doses' in getattr(self, 'initial_data', {}):
            from django.utils import timezone
            validated_data['supply_updated_at'] = timezone.now()

        medication = super().create(validated_data)
        # Automatically generate default reminder times based on clinical dosage pattern (e.g. 1+0+1)
        ScheduleBuilder.generate_reminders_for_medication(medication)
        return medication

    def update(self, instance, validated_data):
        if 'refill_remaining_doses' in validated_data:
            from django.utils import timezone
            validated_data['supply_updated_at'] = timezone.now()
        return super().update(instance, validated_data)


class MedicationAdherenceSerializer(serializers.ModelSerializer):
    medication_name = serializers.CharField(source='medication.name', read_only=True)
    strength = serializers.CharField(source='medication.strength', read_only=True)

    class Meta:
        model = MedicationAdherence
        fields = [
            'id',
            'medication',
            'medication_name',
            'strength',
            'reminder',
            'action',
            'scheduled_time',
            'recorded_time',
            'skip_reason',
        ]
        read_only_fields = ['id', 'recorded_time']


class RecordAdherenceInputSerializer(serializers.Serializer):
    action = serializers.ChoiceField(choices=MedicationAdherence.Action.choices)
    scheduled_time = serializers.DateTimeField(required=False, default=timezone.now)
    reminder_id = serializers.UUIDField(required=False, allow_null=True)
    skip_reason = serializers.CharField(required=False, allow_blank=True, default="", max_length=255)

    def to_internal_value(self, data):
        # Accept 'reason' as an alias for 'skip_reason' (used by the reminder action endpoint).
        if hasattr(data, 'copy'):
            data = data.copy()
        if 'skip_reason' not in data and 'reason' in data:
            data['skip_reason'] = data.get('reason')
        return super().to_internal_value(data)

    def validate(self, attrs):
        # PRD MED-4: a skipped dose must state why.
        if attrs['action'] == MedicationAdherence.Action.SKIPPED and not attrs.get('skip_reason', '').strip():
            raise serializers.ValidationError({"skip_reason": tr("A reason is required when skipping a dose.")})
        return attrs


class ConfirmMedicationReviewSerializer(serializers.Serializer):
    """Patient review of a medication's reminder schedule (PRD §7.4 / MED-3)."""
    reminder_times = serializers.ListField(
        child=serializers.TimeField(), required=False, allow_empty=True, max_length=8,
        help_text="Optional custom reminder times (HH:MM). Omit to accept the suggested schedule.",
    )

