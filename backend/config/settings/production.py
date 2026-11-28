"""
Production settings for MediVault.
"""
from django.core.exceptions import ImproperlyConfigured

from .base import *

DEBUG = False

# SECRET_KEY also signs every JWT. Refuse to boot with the public placeholder or a weak key,
# otherwise anyone could forge access tokens for any account.
_PLACEHOLDER_MARKERS = ('insecure', 'change-this', 'change-me', 'changeme', 'generate-a-secure')
if (
    not SECRET_KEY
    or len(SECRET_KEY) < 50
    or any(marker in SECRET_KEY.lower() for marker in _PLACEHOLDER_MARKERS)
):
    raise ImproperlyConfigured(
        "DJANGO_SECRET_KEY must be set to a unique random value of at least 50 characters in production. "
        "Generate one with: python -c \"from django.core.management.utils import get_random_secret_key; "
        "print(get_random_secret_key())\""
    )

# Security Middleware & SSL
SECURE_SSL_REDIRECT = env.bool('DJANGO_SECURE_SSL_REDIRECT', default=True)
SECURE_PROXY_SSL_HEADER = ('HTTP_X_FORWARDED_PROTO', 'https')

# Cookie Security
SESSION_COOKIE_SECURE = True
CSRF_COOKIE_SECURE = True
SESSION_COOKIE_HTTPONLY = True
CSRF_COOKIE_HTTPONLY = True
SESSION_COOKIE_SAMESITE = 'Lax'
CSRF_COOKIE_SAMESITE = 'Lax'

# Browser Hardening Headers
SECURE_BROWSER_XSS_FILTER = True
SECURE_CONTENT_TYPE_NOSNIFF = True
X_FRAME_OPTIONS = 'DENY'

# HTTP Strict Transport Security (HSTS)
SECURE_HSTS_SECONDS = env.int('DJANGO_SECURE_HSTS_SECONDS', default=31536000)  # 1 year
SECURE_HSTS_INCLUDE_SUBDOMAINS = True
SECURE_HSTS_PRELOAD = True

# Origin and Host Controls
CORS_ALLOW_ALL_ORIGINS = False
ALLOWED_HOSTS = env.list('DJANGO_ALLOWED_HOSTS', default=['medivault.app', 'api.medivault.app', 'localhost'])

# Production runs behind the nginx reverse proxy (one trusted hop).
NUM_PROXIES = env.int('DJANGO_NUM_PROXIES', default=1)
REST_FRAMEWORK['NUM_PROXIES'] = NUM_PROXIES

# Production Rate Limits
REST_FRAMEWORK['DEFAULT_THROTTLE_CLASSES'] = [
    'rest_framework.throttling.AnonRateThrottle',
    'rest_framework.throttling.UserRateThrottle',
]
REST_FRAMEWORK['DEFAULT_THROTTLE_RATES'] = {
    'anon': '30/minute',
    'user': '120/minute',
    'auth_login': '5/minute',
    'ocr_upload': '10/hour',
    'ai_query': '30/hour',
}


