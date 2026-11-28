"""Shared fixtures/helpers for functional QA tests. Imported by each test module."""
import io
import itertools
import pytest
from django.core.cache import cache
from rest_framework.test import APIClient
from rest_framework_simplejwt.tokens import RefreshToken

_seq = itertools.count(100000)


def next_phone():
    return f"+88017{next(_seq):08d}"


@pytest.fixture(autouse=True)
def qa_clear_cache():
    cache.clear()
    yield
    cache.clear()


@pytest.fixture
def client():
    return APIClient()


def make_patient(email=True, name="QA Patient"):
    from apps.accounts.models import User
    phone = next_phone()
    u = User.objects.create_user(
        phone_number=phone, full_name=name, role=User.Role.PATIENT,
        email=(f"p{phone[-8:]}@qa.test" if email else None), is_phone_verified=True,
    )
    return u


def make_doctor(verified=True, name="QA Doctor"):
    from apps.accounts.models import User
    phone = next_phone()
    u = User.objects.create_user(phone_number=phone, full_name=name, role=User.Role.DOCTOR,
                                 email=f"d{phone[-8:]}@qa.test")
    dp = u.doctor_profile
    dp.bmdc_registration_number = f"A-{phone[-6:]}"
    dp.is_verified_practitioner = verified
    dp.save()
    return u


def make_clinic():
    from apps.clinics.models import Clinic
    return Clinic.objects.create(name="QA Clinic", branch="Main", address="Dhaka", contact_phone="+8801700000001")


def make_assistant(clinic):
    from apps.accounts.models import User
    from apps.clinics.models import ClinicAssistantProfile
    phone = next_phone()
    u = User.objects.create_user(phone_number=phone, full_name="QA Assistant", role=User.Role.ASSISTANT)
    ClinicAssistantProfile.objects.create(user=u, clinic=clinic, desk_serial="Desk-1", is_active=True)
    return u


def auth(client, user):
    client.credentials(HTTP_AUTHORIZATION=f"Bearer {RefreshToken.for_user(user).access_token}")
    return client


def jpeg_bytes(size=(60, 40)):
    from PIL import Image
    b = io.BytesIO()
    Image.new("RGB", size, (255, 255, 255)).save(b, format="JPEG")
    return b.getvalue()


def png_bytes():
    from PIL import Image
    b = io.BytesIO()
    Image.new("RGB", (30, 30), (0, 0, 0)).save(b, format="PNG")
    return b.getvalue()


def pdf_bytes(lines=None):
    from reportlab.pdfgen import canvas
    b = io.BytesIO()
    c = canvas.Canvas(b)
    y = 800
    for ln in (lines or ["QA test document with enough embedded text to pass the fifty character limit."]):
        c.drawString(40, y, ln)
        y -= 20
    c.save()
    return b.getvalue()


def heic_bytes():
    import pillow_heif
    from PIL import Image
    pillow_heif.register_heif_opener()
    b = io.BytesIO()
    Image.new("RGB", (64, 64), (200, 50, 50)).save(b, format="HEIF")
    return b.getvalue()
