"""
Sign-in rules for accounts awaiting deletion (T10.100).

While a deletion is pending the account is locked: access tokens issued before the request stop
working at once (their refresh tokens are blacklisted when the deletion is requested), and the
password login refuses it. Signing in with an emailed code (POST /auth/otp/verify/) is the one way
back in, and it cancels the deletion.
"""
from rest_framework_simplejwt.authentication import JWTAuthentication
from rest_framework_simplejwt.exceptions import AuthenticationFailed

from apps.common.i18n import tr

from .deletion import is_pending_deletion


class MediVaultJWTAuthentication(JWTAuthentication):
    def get_user(self, validated_token):
        user = super().get_user(validated_token)
        if is_pending_deletion(user):
            raise AuthenticationFailed(
                tr("This account is scheduled for deletion. Sign in with a code to cancel the deletion."),
                code='account_pending_deletion')
        return user


def user_authentication_rule(user):
    """SimpleJWT password login: active accounts that are not awaiting deletion."""
    return user is not None and user.is_active and not is_pending_deletion(user)
