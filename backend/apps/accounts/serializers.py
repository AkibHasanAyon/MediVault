import re
from rest_framework import serializers
from django.contrib.auth.password_validation import validate_password
from .models import User
from apps.common.i18n import tr

def validate_bangladeshi_phone(value: str) -> str:
    """Validates and formats Bangladesh phone numbers into E.164 (+8801XXXXXXXXX)."""
    cleaned = re.sub(r'[\s\-()]', '', value)
    if cleaned.startswith('01') and len(cleaned) == 11:
        cleaned = f"+88{cleaned}"
    elif cleaned.startswith('8801') and len(cleaned) == 13:
        cleaned = f"+{cleaned}"
    
    pattern = r'^\+8801[3-9]\d{8}$'
    if not re.match(pattern, cleaned):
        raise serializers.ValidationError(
            tr("Enter a valid Bangladesh mobile number (e.g. +8801712345678 or 01712345678).")
        )
    return cleaned


class UserSerializer(serializers.ModelSerializer):
    """Public serialization of user profile."""
    class Meta:
        model = User
        fields = (
            'id',
            'phone_number',
            'email',
            'full_name',
            'role',
            'preferred_language',
            'is_phone_verified',
            'is_email_verified',
            'created_at',
        )
        read_only_fields = ('id', 'is_phone_verified', 'is_email_verified', 'created_at')


class UserRegistrationSerializer(serializers.ModelSerializer):
    """Serializer for initial user signup."""
    password = serializers.CharField(write_only=True, required=True, validators=[validate_password])
    email = serializers.EmailField(required=False, allow_blank=True, allow_null=True)

    class Meta:
        model = User
        fields = (
            'id',
            'phone_number',
            'email',
            'password',
            'full_name',
            'role',
            'preferred_language',
        )
        read_only_fields = ('id',)

    def validate_phone_number(self, value):
        formatted = validate_bangladeshi_phone(value)
        if User.objects.filter(phone_number=formatted).exists():
            raise serializers.ValidationError(tr("An account with this phone number already exists."))
        return formatted

    def validate_email(self, value):
        if value:
            norm = value.strip().lower()
            if User.objects.filter(email__iexact=norm).exists():
                raise serializers.ValidationError(tr("An account with this email address already exists."))
            return norm
        return None

    # ADMIN can never be self-assigned. DOCTOR and ASSISTANT accounts may register,
    # but stay locked out of clinical endpoints until verified / clinic-approved
    # (see apps.common.permissions.is_verified_doctor / is_approved_assistant).
    SELF_REGISTRABLE_ROLES = (User.Role.PATIENT, User.Role.DOCTOR, User.Role.ASSISTANT)

    def validate_role(self, value):
        if value not in self.SELF_REGISTRABLE_ROLES:
            raise serializers.ValidationError(tr("This role cannot be self-registered."))
        return value

    def create(self, validated_data):
        password = validated_data.pop('password')
        user = User.objects.create_user(password=password, **validated_data)
        return user


class OTPVerificationSerializer(serializers.Serializer):
    """Serializer for submitting the 6-digit verification OTP."""
    phone_number = serializers.CharField(required=True)
    otp_code = serializers.CharField(min_length=6, max_length=6, required=True)

    def validate_phone_number(self, value):
        return validate_bangladeshi_phone(value)


class ResendOTPSerializer(serializers.Serializer):
    """Serializer for requesting a fresh OTP."""
    phone_number = serializers.CharField(required=True)

    def validate_phone_number(self, value):
        return validate_bangladeshi_phone(value)


class PatientSelfProfileSerializer(serializers.Serializer):
    """Fields a patient may change about themselves in Settings (T10.37)."""
    from apps.patients.models import PatientProfile as _PP

    full_name = serializers.CharField(min_length=2, max_length=255)
    date_of_birth = serializers.DateField(allow_null=True)
    gender = serializers.ChoiceField(choices=_PP.Gender.choices)
    blood_group = serializers.ChoiceField(choices=_PP.BloodGroup.choices)
    height_cm = serializers.DecimalField(max_digits=5, decimal_places=1, min_value=30, max_value=250, allow_null=True)
    known_allergies = serializers.CharField(max_length=500, allow_blank=True)
    emergency_contact_phone = serializers.CharField(max_length=20, allow_blank=True, allow_null=True)

    def validate_full_name(self, value):
        return value.strip()

    def validate_date_of_birth(self, value):
        from datetime import date
        from django.utils import timezone
        if value and (value > timezone.localdate() or value < date(1900, 1, 1)):
            raise serializers.ValidationError(tr("Enter a real date of birth."))
        return value

    def validate_known_allergies(self, value):
        return value.strip() or "None reported"

    def validate_emergency_contact_phone(self, value):
        if not value:
            return None
        return validate_bangladeshi_phone(value)
