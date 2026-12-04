import random
from rest_framework import status, views, permissions
from rest_framework.response import Response
from rest_framework_simplejwt.tokens import RefreshToken
from drf_spectacular.utils import extend_schema, OpenApiResponse
from django.conf import settings
from django.utils import timezone
from django.core.exceptions import ValidationError as DjangoValidationError

from .models import User
from .terms import CURRENT_TERMS_VERSION, has_current_consent
from .serializers import (
    UserRegistrationSerializer,
    OTPVerificationSerializer,
    ResendOTPSerializer,
    UserSerializer,
    validate_bangladeshi_phone,
)
from .services.otp_service import OTPService, OTPCooldownActive
from apps.notifications.services import MessagingService


NO_EMAIL_MESSAGE = (
    "This account has no email address. MediVault sends sign-in codes by email only — "
    "ask the clinic desk or MediVault support to add your email."
)


def send_verification_code(user, enforce_cooldown=True):
    """
    Issue a code and email it. Returns None when sent, or the error Response to return.
    Codes are sent by email only (no SMS gateway); a phone number can still be used to sign in,
    the code then goes to the account's email.
    """
    if not user.email:
        return Response({"success": False, "code": "NO_EMAIL_ON_ACCOUNT", "message": NO_EMAIL_MESSAGE},
                        status=status.HTTP_409_CONFLICT)
    try:
        otp_code = OTPService.generate_otp(user.email, secondary_identifier=user.phone_number,
                                           enforce_cooldown=enforce_cooldown)
    except OTPCooldownActive as exc:
        return Response(
            {"success": False, "message": str(exc), "data": {"resend_countdown_seconds": exc.seconds_remaining}},
            status=status.HTTP_429_TOO_MANY_REQUESTS,
        )
    sent = MessagingService.send_otp(recipient_phone=user.phone_number, recipient_email=user.email,
                                     otp_code=otp_code, user_name=user.full_name)
    if not sent:
        return Response({"success": False, "code": "CODE_NOT_SENT",
                         "message": "We could not send the code to your email. Please try again in a few minutes."},
                        status=status.HTTP_503_SERVICE_UNAVAILABLE)
    return None



class RegisterView(views.APIView):
    """
    Registers a new user (Patient, Doctor, or Clinic Assistant).
    Supports email-first onboarding as well as phone registration.
    """
    permission_classes = [permissions.AllowAny]

    def post(self, request):
        data = request.data.copy()

        if data.get('email'):
            data['email'] = data['email'].strip().lower()

        # A real Bangladesh mobile number is required (T10.49). Generated placeholder numbers
        # could belong to a real person, blocking their sign-up and mis-matching walk-in lookups.
        missing = {}
        if not data.get('phone_number'):
            missing['phone_number'] = ["Enter your mobile number."]
        if not data.get('email'):
            # Verification codes are sent by email only.
            missing['email'] = ["Enter your email address. Your sign-in code is sent there."]
        if str(data.get('role', '')).upper() == 'ASSISTANT':
            # An administrator approves the desk for a named clinic (T10.52).
            from apps.clinics.models import Clinic
            clinic_ok = False
            try:
                clinic_ok = bool(data.get('clinic_id')) and Clinic.objects.filter(id=data.get('clinic_id'), is_active=True).exists()
            except (ValueError, DjangoValidationError):
                clinic_ok = False
            if not clinic_ok:
                missing['clinic_id'] = ["Choose the clinic where you work."]
        accepted = str(request.data.get('accept_terms', '')).lower() in ('true', '1', 'yes', 'on')

        # If no password provided, supply a compliant temporary password
        if not data.get('password'):
            data['password'] = f"MediVault_{random.randint(100000, 999999)}#Pass"

        serializer = UserRegistrationSerializer(data=data)
        errors = {} if serializer.is_valid() else dict(serializer.errors)
        for field, msgs in missing.items():
            errors.setdefault(field, msgs)
        if not accepted:
            errors['accept_terms'] = ["Please read and accept the Terms of use and Privacy notice."]
        if errors:
            return Response(
                {"success": False, "errors": errors, "message": "Validation failed."},
                status=status.HTTP_400_BAD_REQUEST
            )

        user = serializer.save()
        user.terms_accepted_at = timezone.now()
        user.terms_version = CURRENT_TERMS_VERSION
        user.save(update_fields=['terms_accepted_at', 'terms_version'])

        # Update profile with real given information — NO dummy data
        if user.role == User.Role.DOCTOR:
            from apps.doctors.models import DoctorProfile
            doctor_profile, _ = DoctorProfile.objects.get_or_create(user=user)
            bmdc = request.data.get('bmdc_number', '').strip() or request.data.get('bmdc_registration_number', '').strip()
            specialty = request.data.get('specialty', '').strip() or request.data.get('primary_specialty', '').strip()
            qualifications = request.data.get('degrees_qualifications', '').strip() or request.data.get('qualifications', '').strip()
            if bmdc:
                doctor_profile.bmdc_registration_number = bmdc
            if specialty:
                doctor_profile.primary_specialty = specialty
            if qualifications:
                doctor_profile.degrees_qualifications = qualifications
            doctor_profile.save()

        elif user.role == User.Role.PATIENT:
            from apps.patients.models import PatientProfile
            patient_profile, _ = PatientProfile.objects.get_or_create(user=user)
            gender = request.data.get('gender')
            dob = request.data.get('date_of_birth')
            blood_group = request.data.get('blood_group')
            emergency_phone = request.data.get('emergency_contact_phone')
            allergies = request.data.get('known_allergies')

            if gender and gender in PatientProfile.Gender.values:
                patient_profile.gender = gender
            if dob:
                patient_profile.date_of_birth = dob
            if blood_group and blood_group in PatientProfile.BloodGroup.values:
                patient_profile.blood_group = blood_group
            if emergency_phone:
                patient_profile.emergency_contact_phone = emergency_phone
            if allergies:
                patient_profile.known_allergies = allergies
            patient_profile.save()

        elif user.role == User.Role.ASSISTANT:
            from apps.clinics.models import Clinic, ClinicAssistantProfile
            # Only attach to a clinic the registrant explicitly named, and keep the
            # desk locked (is_active=False) until the clinic/admin approves it (PRD AUTH-8).
            clinic_id = request.data.get('clinic_id')
            clinic = None
            if clinic_id:
                try:
                    clinic = Clinic.objects.filter(id=clinic_id, is_active=True).first()
                except (ValueError, DjangoValidationError):
                    clinic = None
            if clinic:
                ClinicAssistantProfile.objects.get_or_create(
                    user=user,
                    defaults={
                        'clinic': clinic,
                        'desk_serial': request.data.get('desk_serial', 'Desk-1'),
                        'is_active': False,
                    }
                )

        problem = send_verification_code(user)
        if problem is not None:
            return problem

        delivery_channel = MessagingService.get_backend()
        message = (
            f"User registered successfully. Verification OTP dispatched via {delivery_channel.upper()}."
        )

        return Response(
            {
                "success": True,
                "message": message,
                "data": {
                    "user_id": str(user.id),
                    "phone_number": user.phone_number,
                    "email": user.email,
                    "role": user.role,
                    "is_phone_verified": user.is_phone_verified,
                    "otp_delivery_channel": delivery_channel,
                }
            },
            status=status.HTTP_201_CREATED
        )


class VerifyPhoneView(views.APIView):
    """
    Verifies the submitted 6-digit OTP code against Email or Phone.
    Marks user as verified and returns JWT Access & Refresh token pair.
    """
    permission_classes = [permissions.AllowAny]

    def post(self, request):
        email = request.data.get('email', '').strip().lower()
        raw_phone = request.data.get('phone_number', '').strip()
        otp_code = request.data.get('otp_code', '').strip()

        if not otp_code:
            return Response(
                {"success": False, "message": "OTP code is required."},
                status=status.HTTP_400_BAD_REQUEST
            )

        identifier = email if email else raw_phone
        if not identifier:
            return Response(
                {"success": False, "message": "Email or phone number is required."},
                status=status.HTTP_400_BAD_REQUEST
            )
        if not email:
            # Codes are issued under the stored +8801… form; accept whatever format the user
            # typed (01…, 8801…, spaces/dashes) by normalising it the same way.
            try:
                raw_phone = validate_bangladeshi_phone(raw_phone)
            except Exception:
                return Response(
                    {"success": False, "message": "Enter a valid Bangladesh mobile number (e.g. 01712345678)."},
                    status=status.HTTP_400_BAD_REQUEST
                )
            identifier = raw_phone

        # 1. Direct OTP verification
        is_valid, msg = OTPService.verify_otp(identifier, otp_code)

        # 2. Dual fallback lookup (email <-> phone) only if primary identifier had no active OTP
        user = None
        if email:
            user = User.objects.filter(email__iexact=email).first()
            if not is_valid and ("not requested" in msg or "expired" in msg) and user and user.phone_number:
                fallback_valid, fallback_msg = OTPService.verify_otp(user.phone_number, otp_code)
                if fallback_valid:
                    is_valid, msg = fallback_valid, fallback_msg
        elif raw_phone:
            try:
                phone_num = validate_bangladeshi_phone(raw_phone)
                user = User.objects.filter(phone_number=phone_num).first()
                if not is_valid and ("not requested" in msg or "expired" in msg) and user and user.email:
                    fallback_valid, fallback_msg = OTPService.verify_otp(user.email, otp_code)
                    if fallback_valid:
                        is_valid, msg = fallback_valid, fallback_msg
            except Exception:
                pass

        if not is_valid:
            return Response(
                {"success": False, "message": msg},
                status=status.HTTP_400_BAD_REQUEST
            )

        if not user:
            return Response(
                {"success": False, "message": "User account not found. Please register."},
                status=status.HTTP_404_NOT_FOUND
            )

        # Mark user verified
        user.is_phone_verified = True
        user.is_email_verified = True
        user.save(update_fields=['is_phone_verified', 'is_email_verified'])

        # Issue JWT pair
        refresh = RefreshToken.for_user(user)
        user_data = build_profile_payload(user)

        tokens_data = {
            "access": str(refresh.access_token),
            "refresh": str(refresh),
            "user": user_data
        }

        return Response(
            {
                "success": True,
                "message": "Identity successfully verified via email.",
                "data": tokens_data,
                "access": str(refresh.access_token),
                "refresh": str(refresh),
                "user": user_data
            },
            status=status.HTTP_200_OK
        )


class RequestOTPView(views.APIView):
    """
    Dispatches a 6-digit OTP code to the registered user's Email or Phone number.
    Rejects unregistered users with a friendly 404 prompting them to register.
    """
    permission_classes = [permissions.AllowAny]

    def post(self, request):
        email = request.data.get('email', '').strip().lower()
        raw_phone = request.data.get('phone_number', '').strip()

        if not email and not raw_phone:
            return Response(
                {"success": False, "message": "Email or phone number is required."},
                status=status.HTTP_400_BAD_REQUEST
            )

        user = None
        if email:
            user = User.objects.filter(email__iexact=email).first()
        elif raw_phone:
            try:
                formatted_phone = validate_bangladeshi_phone(raw_phone)
                user = User.objects.filter(phone_number=formatted_phone).first()
            except Exception:
                pass

        if not user:
            return Response(
                {
                    "success": False,
                    "code": "USER_NOT_FOUND",
                    "message": f"No account registered with {email or raw_phone}. Please click Create Account (নিবন্ধন করুন) to register.",
                },
                status=status.HTTP_404_NOT_FOUND
            )

        problem = send_verification_code(user)
        if problem is not None:
            return problem

        return Response(
            {
                "success": True,
                # Never echo the account's other identifier (email <-> phone) back to the caller.
                "message": "Verification code sent by email.",
                "data": {
                    "channel": "email",
                    "resend_countdown_seconds": OTPService.RESEND_COOLDOWN_SECONDS,
                }
            },
            status=status.HTTP_200_OK
        )



class ResendOTPView(views.APIView):
    """
    Resends a fresh 6-digit OTP code to the registered user.
    Enforces rate limits and 60-second cooldown period.
    """
    permission_classes = [permissions.AllowAny]

    def post(self, request):
        email = request.data.get('email', '').strip().lower()
        raw_phone = request.data.get('phone_number', '').strip()

        user = None
        if email:
            user = User.objects.filter(email__iexact=email).first()
        elif raw_phone:
            try:
                formatted_phone = validate_bangladeshi_phone(raw_phone)
                user = User.objects.filter(phone_number=formatted_phone).first()
            except Exception:
                pass

        if not user:
            return Response(
                {"success": False, "message": "No account registered with this identifier."},
                status=status.HTTP_404_NOT_FOUND
            )

        problem = send_verification_code(user)
        if problem is not None:
            return problem

        return Response(
            {
                "success": True,
                "message": "A new code was sent by email.",
                "data": {
                    "resend_countdown_seconds": 60,
                    "channel": "email",
                }
            },
            status=status.HTTP_200_OK
        )


class LogoutView(views.APIView):
    """Blacklists the refresh token upon user logout."""
    permission_classes = [permissions.AllowAny]

    def post(self, request):
        refresh_token = request.data.get('refresh')
        if refresh_token:
            try:
                token = RefreshToken(refresh_token)
                token.blacklist()
            except Exception:
                pass
        return Response({"success": True, "message": "Logged out successfully."}, status=status.HTTP_200_OK)



def _clinic_doctor_rows(associations):
    return [
        {
            "doctor_profile_id": str(a.doctor_id),
            "name": a.doctor.user.full_name,
            "specialty": a.doctor.primary_specialty,
            "chamber_number": a.chamber_number,
            "is_verified": a.doctor.is_verified_practitioner,
            "session_days": a.session_days,
            "session_hours": f"{a.session_start_time:%H:%M}–{a.session_end_time:%H:%M}" if a.session_start_time and a.session_end_time else "",
        }
        for a in associations
    ]


def build_profile_payload(user) -> dict:
    """
    The signed-in user's profile as the frontend needs it (login response and GET /auth/profile/).
    Role extras let each portal work without hard-coded ids:
    - doctor: BM&DC number, verification status and the clinics they sit at;
    - assistant: their clinic and the doctors at that clinic (for issuing tokens).
    """
    data = UserSerializer(user).data
    data['terms_accepted'] = has_current_consent(user)
    if hasattr(user, 'patient_profile'):
        pp = user.patient_profile
        data['health_profile'] = {
            'date_of_birth': str(pp.date_of_birth) if pp.date_of_birth else None,
            'gender': pp.gender,
            'blood_group': pp.blood_group,
            'height_cm': float(pp.height_cm) if pp.height_cm is not None else None,
            'known_allergies': pp.known_allergies,
            'emergency_contact_phone': pp.emergency_contact_phone,
        }
    data['terms_version_current'] = CURRENT_TERMS_VERSION
    if hasattr(user, 'patient_profile'):
        data['patient_profile_id'] = str(user.patient_profile.id)
    if hasattr(user, 'doctor_profile'):
        dp = user.doctor_profile
        data['doctor_profile_id'] = str(dp.id)
        data['bmdc_number'] = getattr(dp, 'bmdc_number', '')
        data['is_verified_practitioner'] = dp.is_verified_practitioner
        data['verified_at'] = dp.verified_at.isoformat() if dp.verified_at else None
        data['specialty'] = dp.primary_specialty
        clinics = [
            {
                "id": str(a.clinic_id),
                "name": a.clinic.name,
                "branch": a.clinic.branch,
                "chamber_number": a.chamber_number,
            }
            for a in dp.clinic_associations.select_related('clinic').filter(clinic__is_active=True)
        ]
        data['clinics'] = clinics
        if clinics:
            data['clinic_id'] = clinics[0]['id']
    if hasattr(user, 'assistant_profile'):
        ap = user.assistant_profile
        data['assistant_profile_id'] = str(ap.id)
        data['desk_serial'] = ap.desk_serial
        data['desk_active'] = ap.is_active
        if ap.clinic:
            data['clinic_id'] = str(ap.clinic.id)
            data['clinic_name'] = ap.clinic.name
            data['clinic_branch'] = ap.clinic.branch
            data['clinic_doctors'] = _clinic_doctor_rows(
                ap.clinic.doctor_associations.select_related('doctor__user').order_by('doctor__user__full_name')
            )
    return data


class UserProfileView(views.APIView):
    """Returns the authenticated user's profile details."""
    permission_classes = [permissions.IsAuthenticated]

    @extend_schema(responses={200: UserSerializer})
    def get(self, request):
        user = request.user
        data = build_profile_payload(user)
        return Response({"success": True, "data": data, **data})

    PATIENT_FIELDS = {'full_name', 'date_of_birth', 'gender', 'blood_group', 'height_cm', 'known_allergies',
                      'emergency_contact_phone'}

    def patch(self, request):
        """
        Self-service settings (T10.37). Everyone: preferred_language. Patients also: their name and
        health profile. Role, phone and email are never editable here (phone/email changes need
        verification; staff names appear on prescriptions and are changed by an administrator).
        """
        from .serializers import PatientSelfProfileSerializer
        user = request.user
        allowed = {'preferred_language'} | (self.PATIENT_FIELDS if hasattr(user, 'patient_profile') else set())
        if hasattr(user, 'assistant_profile'):
            allowed |= {'desk_serial'}
        unknown = set(request.data) - allowed
        if unknown:
            return Response({"error": f"These fields cannot be changed here: {', '.join(sorted(unknown))}."},
                            status=status.HTTP_403_FORBIDDEN)
        if 'preferred_language' in request.data:
            lang = request.data.get('preferred_language')
            valid = {c[0] for c in User.Language.choices}
            if lang not in valid:
                return Response({"preferred_language": [f"Choose one of: {', '.join(sorted(valid))}."]},
                                status=status.HTTP_400_BAD_REQUEST)
            user.preferred_language = lang
            user.save(update_fields=['preferred_language'])
        if 'desk_serial' in request.data:
            label = str(request.data.get('desk_serial') or '').strip()
            if not 1 <= len(label) <= 50:
                return Response({"success": False, "errors": {"desk_serial": ["Use 1–50 characters, e.g. Desk-2."]}},
                                status=status.HTTP_400_BAD_REQUEST)
            ap = user.assistant_profile
            ap.desk_serial = label
            ap.save(update_fields=['desk_serial'])
        patient_data = {k: v for k, v in request.data.items() if k in self.PATIENT_FIELDS}
        if patient_data:
            ser = PatientSelfProfileSerializer(data=patient_data, partial=True)
            if not ser.is_valid():
                return Response({"success": False, "errors": ser.errors, "message": "Please check your details."},
                                status=status.HTTP_400_BAD_REQUEST)
            v = dict(ser.validated_data)
            if 'full_name' in v:
                user.full_name = v.pop('full_name')
                user.save(update_fields=['full_name'])
            if v:
                pp = user.patient_profile
                for k, val in v.items():
                    setattr(pp, k, val)
                pp.save(update_fields=list(v))
        data = build_profile_payload(user)
        return Response({"success": True, "data": data, **data})



class ConsentView(views.APIView):
    """
    POST /api/v1/auth/consent/ {"version": "<current>"} — record acceptance of the current
    Terms of use & privacy notice (existing users are asked once after a version change).
    """
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        version = str(request.data.get('version', ''))
        if version != CURRENT_TERMS_VERSION:
            return Response({"error": "Please accept the current version of the terms.", "current_version": CURRENT_TERMS_VERSION},
                            status=status.HTTP_400_BAD_REQUEST)
        user = request.user
        user.terms_accepted_at = timezone.now()
        user.terms_version = CURRENT_TERMS_VERSION
        user.save(update_fields=['terms_accepted_at', 'terms_version'])
        return Response({"success": True, "data": build_profile_payload(user)})


class DataExportView(views.APIView):
    """GET /api/v1/auth/export/ — the patient's own data as a ZIP (T10.71, design P34)."""
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        from django.http import HttpResponse
        from apps.notifications.inbox import notify
        from .export import build_export
        user = request.user
        if not hasattr(user, 'patient_profile'):
            return Response({"error": "Data export is available for patient accounts."}, status=status.HTTP_403_FORBIDDEN)
        data = build_export(user)
        notify(user, 'DATA_EXPORT', "Your data was downloaded",
               f"A copy of your MediVault data was downloaded on {timezone.localtime():%d %b %Y at %H:%M}. "
               "If this was not you, sign out everywhere and contact support.", '/patient/privacy')
        resp = HttpResponse(data, content_type='application/zip')
        resp['Content-Disposition'] = f'attachment; filename="medivault-export-{timezone.localdate()}.zip"'
        resp['Cache-Control'] = 'no-store'
        return resp
