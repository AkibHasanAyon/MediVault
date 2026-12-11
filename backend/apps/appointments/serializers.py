import re
from rest_framework import serializers
from .models import Appointment, PreAppointmentSummary, QueueEntry
from apps.clinics.models import Clinic
from apps.doctors.models import DoctorProfile
from apps.common.i18n import tr

class PreAppointmentSummarySerializer(serializers.ModelSerializer):
    class Meta:
        model = PreAppointmentSummary
        fields = [
            'id',
            'appointment',
            'primary_concern',
            'reported_symptoms',
            'medication_side_effects',
            'ai_synthesized_brief',
            'created_at',
            'updated_at',
        ]
        read_only_fields = ['id', 'ai_synthesized_brief', 'created_at', 'updated_at']


class IntakeSubmissionSerializer(serializers.Serializer):
    primary_concern = serializers.CharField(required=True, min_length=3)
    reported_symptoms = serializers.CharField(required=True, min_length=3)
    medication_side_effects = serializers.CharField(required=False, allow_blank=True, default="")


class AppointmentSerializer(serializers.ModelSerializer):
    doctor_name = serializers.CharField(source='doctor.user.full_name', read_only=True)
    doctor_specialty = serializers.CharField(source='doctor.specialties', read_only=True)
    clinic_name = serializers.CharField(source='clinic.name', read_only=True)
    patient_name = serializers.CharField(source='patient.user.full_name', read_only=True)
    family_member_name = serializers.CharField(source='family_member.full_name', read_only=True, default=None)
    pre_summary = PreAppointmentSummarySerializer(read_only=True)

    class Meta:
        model = Appointment
        fields = [
            'id',
            'patient',
            'patient_name',
            'family_member',
            'family_member_name',
            'doctor',
            'doctor_name',
            'doctor_specialty',
            'clinic',
            'clinic_name',
            'scheduled_date',
            'slot_time',
            'status',
            'pre_summary',
            'created_at',
        ]
        # The owner comes from the authenticated patient and status from the queue workflow;
        # clients can never set either (no moving appointments between patients).
        read_only_fields = ['id', 'patient', 'status', 'created_at']

    def validate_family_member(self, value):
        # A booking can only be for the account holder or one of their own family profiles.
        request = self.context.get('request')
        owner = getattr(getattr(request, 'user', None), 'patient_profile', None)
        if value is not None and (owner is None or value.primary_account_id != owner.id):
            raise serializers.ValidationError(tr("Family member not found on your account."))
        return value

    def validate(self, attrs):
        if self.instance is not None:
            if 'family_member' in attrs and attrs['family_member'] != self.instance.family_member:
                raise serializers.ValidationError({"family_member": tr("Cannot be changed after booking; cancel and book again.")})
            for field in ('doctor', 'clinic'):
                if field in attrs and attrs[field] != getattr(self.instance, field):
                    raise serializers.ValidationError({field: tr("Cannot be changed after booking; cancel and book again.")})
            return attrs

        # New booking: a verified doctor who holds a chamber at that clinic, on a day that hasn't passed.
        from django.utils import timezone
        doctor, clinic, day = attrs.get('doctor'), attrs.get('clinic'), attrs.get('scheduled_date')
        if doctor is not None and not doctor.is_verified_practitioner:
            raise serializers.ValidationError({"doctor": tr("This doctor's registration is not verified yet.")})
        if doctor is not None and clinic is not None and not doctor.clinic_associations.filter(clinic=clinic).exists():
            raise serializers.ValidationError({"clinic": tr("This doctor does not hold a chamber at the selected clinic.")})
        if clinic is not None and not clinic.is_active:
            raise serializers.ValidationError({"clinic": tr("This clinic is not taking appointments.")})
        if day is not None and day < timezone.localdate():
            raise serializers.ValidationError({"scheduled_date": tr("Choose today or a future date.")})
        # One active booking per person, doctor and day.
        request = self.context.get('request')
        patient = getattr(getattr(request, 'user', None), 'patient_profile', None)
        if patient is not None and doctor is not None and day is not None and Appointment.objects.filter(
            patient=patient, family_member=attrs.get('family_member'), doctor=doctor, scheduled_date=day,
            status=Appointment.Status.BOOKED,
        ).exists():
            raise serializers.ValidationError(
                {"scheduled_date": tr("There is already a booking with this doctor on this day. Cancel it first to change the time.")})
        return attrs


class QueueEntrySerializer(serializers.ModelSerializer):
    clinic_name = serializers.CharField(source='clinic.name', read_only=True)
    doctor_name = serializers.CharField(source='doctor.user.full_name', read_only=True)
    doctor_specialties = serializers.CharField(source='doctor.specialties', read_only=True)
    patient_name = serializers.CharField(source='patient.user.full_name', read_only=True)
    patient_phone = serializers.CharField(source='patient.user.phone_number', read_only=True)
    family_member_name = serializers.CharField(source='family_member.full_name', read_only=True, default=None)

    class Meta:
        model = QueueEntry
        fields = [
            'id',
            'clinic',
            'clinic_name',
            'doctor',
            'doctor_name',
            'doctor_specialties',
            'patient',
            'patient_name',
            'patient_phone',
            'family_member',
            'family_member_name',
            'appointment',
            'notification_status',
            'notified_at',
            'token_number',
            'token_display',
            'queue_date',
            'state',
            'estimated_wait_minutes',
            'called_at',
            'completed_at',
            'created_at',
            'updated_at',
        ]
        read_only_fields = ['id', 'token_number', 'token_display', 'notification_status', 'notified_at', 'created_at', 'updated_at']


class AssignTokenSerializer(serializers.Serializer):
    patient_phone = serializers.CharField(required=True)
    patient_name = serializers.CharField(required=False, allow_blank=True, default="Walk-in Patient")
    gender = serializers.ChoiceField(choices=['MALE', 'FEMALE', 'OTHER'], required=False, default='MALE')
    doctor_id = serializers.UUIDField(required=True)
    clinic_id = serializers.UUIDField(required=False, allow_null=True)
    appointment_id = serializers.UUIDField(required=False, allow_null=True)
    family_member_id = serializers.UUIDField(required=False, allow_null=True)

    def validate_patient_phone(self, value):
        cleaned = re.sub(r'[\s\-()]', '', value)
        if cleaned.startswith('008801'):
            cleaned = '+' + cleaned[2:]
        elif cleaned.startswith('8801'):
            cleaned = '+' + cleaned
        if not re.match(r'^(?:\+8801|01)[3-9]\d{8}$', cleaned):
            raise serializers.ValidationError(tr("Enter a valid Bangladesh mobile phone number (e.g. 01712345678 or +8801712345678)."))
        # Standardize to international format
        if cleaned.startswith('01'):
            cleaned = '+88' + cleaned
        return cleaned


class QueueStatusUpdateSerializer(serializers.Serializer):
    state = serializers.ChoiceField(choices=QueueEntry.State.choices, required=True)


class DoctorCallNextSerializer(serializers.Serializer):
    entry_id = serializers.UUIDField(required=False, allow_null=True)
