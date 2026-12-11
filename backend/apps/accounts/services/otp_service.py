import secrets
import hashlib
import logging
from datetime import timedelta

from django.db import transaction
from django.utils import timezone

from apps.common.i18n import msg

logger = logging.getLogger('medivault.auth')


class OTPCooldownActive(Exception):
    """Raised when a new code is requested before the resend cooldown has elapsed."""

    def __init__(self, seconds_remaining: int):
        self.seconds_remaining = seconds_remaining
        super().__init__(f"Please wait {seconds_remaining}s before requesting a new code.")


class OTPService:
    """
    6-digit OTP generation and verification (PRD AUTH-2 / AUTH-3).

    - Codes are stored only as salted SHA-256 hashes in the database (single source of truth).
    - One issued code may be registered under several identifiers (email + phone) so either can
      verify, but all copies share ONE attempt budget: MAX_ATTEMPTS wrong guesses in total,
      across identifiers and endpoints, invalidate the code everywhere.
    - A new code can be requested at most once per RESEND_COOLDOWN_SECONDS per identifier.
    """
    EXPIRY_SECONDS = 300
    MAX_ATTEMPTS = 3
    RESEND_COOLDOWN_SECONDS = 60

    @classmethod
    def _normalize(cls, identifier: str) -> str:
        return identifier.strip().lower() if identifier else ""

    @staticmethod
    def _hash(salt: str, code: str) -> str:
        return hashlib.sha256((salt + code).encode()).hexdigest()

    @classmethod
    def seconds_until_resend(cls, *identifiers: str) -> int:
        """Seconds left on the resend cooldown for any of the identifiers (0 = may resend)."""
        from apps.accounts.models import OTPToken
        targets = [cls._normalize(i) for i in identifiers if cls._normalize(i)]
        last = OTPToken.objects.filter(identifier__in=targets).order_by('-created_at').first()
        if not last:
            return 0
        elapsed = (timezone.now() - last.created_at).total_seconds()
        return max(0, int(cls.RESEND_COOLDOWN_SECONDS - elapsed + 0.999))

    @classmethod
    def generate_otp(cls, identifier: str, secondary_identifier: str | None = None,
                     enforce_cooldown: bool = False) -> str:
        """
        Issues a fresh 6-digit code for the identifier (and optional secondary identifier).
        Any previous unused code for those identifiers is invalidated.
        With enforce_cooldown=True, raises OTPCooldownActive inside the resend window.
        """
        from apps.accounts.models import OTPToken

        targets = {cls._normalize(identifier), cls._normalize(secondary_identifier or "")} - {""}
        if enforce_cooldown:
            remaining = cls.seconds_until_resend(*targets)
            if remaining > 0:
                raise OTPCooldownActive(remaining)

        raw_code = f"{secrets.randbelow(1000000):06d}"
        salt = secrets.token_hex(8)
        hashed_code = cls._hash(salt, raw_code)
        expires_at = timezone.now() + timedelta(seconds=cls.EXPIRY_SECONDS)

        with transaction.atomic():
            OTPToken.objects.filter(identifier__in=targets, is_used=False).update(is_used=True)
            for target in targets:
                OTPToken.objects.create(
                    identifier=target, code_hash=hashed_code, salt=salt,
                    attempts=0, expires_at=expires_at, is_used=False,
                )

        logger.info("Issued OTP for %d identifier(s) (TTL %ds)", len(targets), cls.EXPIRY_SECONDS)
        return raw_code

    @classmethod
    def verify_otp(cls, identifier: str, submitted_code: str) -> tuple[bool, str]:
        """
        Verifies a code for the identifier. Returns (is_valid, message).
        Every wrong guess counts against the shared budget of that issuance.
        """
        from apps.accounts.models import OTPToken

        code = submitted_code.strip() if submitted_code else ""
        if not code or len(code) != 6 or not code.isdigit():
            return False, msg("Please enter a valid 6-digit verification code.")

        norm = cls._normalize(identifier)
        if not norm:
            return False, msg("Identifier is required.")

        with transaction.atomic():
            token = (
                OTPToken.objects.select_for_update()
                .filter(identifier=norm, is_used=False)
                .order_by('-created_at')
                .first()
            )
            if token is None:
                return False, msg("Verification code has expired or was not requested. Please request a new code.")

            # All copies of this issuance (same salt) share one state.
            issuance = OTPToken.objects.select_for_update().filter(salt=token.salt, is_used=False)

            if token.expires_at < timezone.now():
                issuance.update(is_used=True)
                return False, msg("Verification code has expired. Please request a new code.")

            if token.attempts >= cls.MAX_ATTEMPTS:
                issuance.update(is_used=True)
                return False, msg("Maximum verification attempts exceeded. Please request a new code.")

            if cls._hash(token.salt, code) != token.code_hash:
                attempts = token.attempts + 1
                if attempts >= cls.MAX_ATTEMPTS:
                    issuance.update(attempts=attempts, is_used=True)
                    return False, msg("Maximum verification attempts exceeded. Please request a new code.")
                issuance.update(attempts=attempts)
                return False, f"Invalid OTP code. {cls.MAX_ATTEMPTS - attempts} attempt(s) remaining."

            issuance.update(is_used=True)  # single use, for every identifier
            return True, msg("Verification successful.")
