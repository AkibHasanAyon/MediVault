"""Current version of the Terms of use & privacy notice. Bump it when the text changes:
users who accepted an older version are asked to accept again."""
CURRENT_TERMS_VERSION = "2026-12"


def has_current_consent(user) -> bool:
    return bool(user.terms_accepted_at) and user.terms_version == CURRENT_TERMS_VERSION
