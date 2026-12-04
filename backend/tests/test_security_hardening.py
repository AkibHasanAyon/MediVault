"""
Regression tests for the critical access-control fixes:
- No self-assigned ADMIN role; DOCTOR/ASSISTANT accounts are locked until verified/approved.
- Doctor brief requires an active consultation share.
- Queue WebSocket never leaks patient identity to non-staff listeners.
- Production settings refuse a placeholder SECRET_KEY.
"""
import asyncio
import os
import subprocess
import sys
from pathlib import Path

import pytest
from channels.testing import WebsocketCommunicator
from django.utils import timezone
from rest_framework.test import APIClient
from rest_framework_simplejwt.tokens import RefreshToken

from apps.accounts.models import User
from apps.appointments.models import QueueEntry
from apps.clinics.models import Clinic, ClinicAssistantProfile, ClinicDoctorAssociation
from config.asgi import application

BACKEND_DIR = Path(__file__).resolve().parent.parent


def _register(client, **overrides):
    payload = {
        "phone_number": "01755500001",
        "email": "new.user@example.com",
        "password": "StrongPassword#2026",
        "full_name": "New User",
        "role": "PATIENT",
        "accept_terms": True,
    }
    payload.update(overrides)
    return client.post('/api/v1/auth/register/', data=payload, format='json')


@pytest.fixture
def api_client():
    return APIClient()


@pytest.fixture
def clinic():
    return Clinic.objects.create(name="Green Life", address="Dhaka", contact_phone="+8801755500100")


@pytest.mark.django_db
class TestRoleSelfAssignment:

    def test_admin_role_cannot_be_self_registered(self, api_client):
        res = _register(api_client, role="ADMIN")
        assert res.status_code == 400
        assert "role" in res.data["errors"]
        assert not User.objects.filter(email="new.user@example.com").exists()

    def test_self_registered_doctor_is_locked_until_verified(self, api_client):
        res = _register(api_client, role="DOCTOR", bmdc_number="A-11111")
        assert res.status_code == 201
        doctor = User.objects.get(email="new.user@example.com")
        assert doctor.doctor_profile.is_verified_practitioner is False

        api_client.force_authenticate(user=doctor)
        assert api_client.get('/api/v1/doctor/queue/live/').status_code == 403
        assert api_client.post('/api/v1/sharing/scan/', {"token": "x" * 43}, format='json').status_code == 403
        assert api_client.post('/api/v1/prescriptions/', {}, format='json').status_code == 403

        # Once an admin verifies the BM&DC registration, access opens up
        doctor.doctor_profile.is_verified_practitioner = True
        doctor.doctor_profile.save()
        doctor.refresh_from_db()
        api_client.force_authenticate(user=doctor)
        assert api_client.get('/api/v1/doctor/queue/live/').status_code != 403

    def test_assistant_is_not_auto_attached_to_first_clinic(self, api_client, clinic):
        res = _register(api_client, role="ASSISTANT")
        assert res.status_code == 201
        assistant = User.objects.get(email="new.user@example.com")
        assert not ClinicAssistantProfile.objects.filter(user=assistant).exists()

        api_client.force_authenticate(user=assistant)
        assert api_client.get('/api/v1/assistant/queue/today/').status_code == 403

    def test_assistant_requires_clinic_approval(self, api_client, clinic):
        res = _register(api_client, role="ASSISTANT", clinic_id=str(clinic.id))
        assert res.status_code == 201
        assistant = User.objects.get(email="new.user@example.com")
        profile = ClinicAssistantProfile.objects.get(user=assistant)
        assert profile.clinic == clinic
        assert profile.is_active is False

        api_client.force_authenticate(user=assistant)
        assert api_client.get('/api/v1/assistant/queue/today/').status_code == 403

        profile.is_active = True
        profile.save()
        assistant.refresh_from_db()
        api_client.force_authenticate(user=assistant)
        assert api_client.get('/api/v1/assistant/queue/today/').status_code == 200


@pytest.mark.django_db(transaction=True)
class TestQueueWebSocketPrivacy:

    @pytest.fixture(autouse=True)
    def setup_queue(self, clinic):
        self.clinic = clinic
        self.other_clinic = Clinic.objects.create(name="Other Clinic", address="Ctg", contact_phone="+8801755500200")

        doctor_user = User.objects.create_user(
            phone_number="+8801755500002", full_name="Dr. Verified", role=User.Role.DOCTOR, email="dr.v@example.com"
        )
        self.doctor = doctor_user.doctor_profile
        self.doctor.is_verified_practitioner = True
        self.doctor.save()
        ClinicDoctorAssociation.objects.create(
            clinic=clinic, doctor=self.doctor, chamber_number="1", session_days="Sat",
            session_start_time="17:00", session_end_time="21:00",
        )

        patient_user = User.objects.create_user(
            phone_number="+8801755500003", full_name="Secret Patient Name", role=User.Role.PATIENT
        )
        QueueEntry.objects.create(
            clinic=clinic, doctor=self.doctor, patient=patient_user.patient_profile,
            token_number=1, queue_date=timezone.localdate(), state=QueueEntry.State.WAITING,
        )
        self.patient_jwt = str(RefreshToken.for_user(patient_user).access_token)

        assistant_user = User.objects.create_user(
            phone_number="+8801755500004", full_name="Desk", role=User.Role.ASSISTANT
        )
        ClinicAssistantProfile.objects.create(user=assistant_user, clinic=clinic, is_active=True)
        self.assistant_jwt = str(RefreshToken.for_user(assistant_user).access_token)

        foreign_assistant = User.objects.create_user(
            phone_number="+8801755500005", full_name="Foreign Desk", role=User.Role.ASSISTANT
        )
        ClinicAssistantProfile.objects.create(user=foreign_assistant, clinic=self.other_clinic, is_active=True)
        self.foreign_assistant_jwt = str(RefreshToken.for_user(foreign_assistant).access_token)

    def _snapshot(self, query=""):
        async def run():
            comm = WebsocketCommunicator(application, f"/ws/queue/{self.clinic.id}/{query}")
            connected, _ = await comm.connect()
            assert connected
            greeting = await comm.receive_json_from()
            await comm.send_json_to({"action": "get_queue_snapshot"})
            snap = await comm.receive_json_from()
            await comm.send_json_to({"action": "subscribe_doctor", "doctor_id": str(self.doctor.id)})
            sub = await comm.receive_json_from()
            await comm.disconnect()
            return greeting, snap, sub
        return asyncio.run(run())

    @pytest.mark.parametrize("who", ["anonymous", "patient", "foreign_assistant"])
    def test_non_staff_never_see_patient_identity(self, who):
        query = {
            "anonymous": "",
            "patient": f"?token={self.patient_jwt}",
            "foreign_assistant": f"?token={self.foreign_assistant_jwt}",
        }[who]
        greeting, snap, sub = self._snapshot(query)
        assert greeting["privileged"] is False
        entry = snap["data"][0]
        assert entry["token_display"]
        assert "patient_name" not in entry
        assert "patient_id" not in entry
        assert "error" in sub  # cannot subscribe to doctor channels

    def test_clinic_assistant_sees_full_snapshot(self):
        greeting, snap, sub = self._snapshot(f"?token={self.assistant_jwt}")
        assert greeting["privileged"] is True
        assert snap["data"][0]["patient_name"] == "Secret Patient Name"
        assert sub["type"] == "SUBSCRIBED_DOCTOR"


@pytest.mark.parametrize("secret", [
    "",
    "insecure-django-secret-key-change-in-production",
    "change-this-to-a-high-entropy-64-char-random-string",
    "too-short",
])
def test_production_settings_reject_weak_secret_key(secret):
    env = {**os.environ, "DJANGO_SECRET_KEY": secret, "DATABASE_URL": "sqlite:///:memory:"}
    result = subprocess.run(
        [sys.executable, "-c", "import config.settings.production"],
        cwd=BACKEND_DIR, env=env, capture_output=True, text=True,
    )
    assert result.returncode != 0
    assert "ImproperlyConfigured" in result.stderr


def test_production_settings_accept_strong_secret_key():
    env = {**os.environ, "DJANGO_SECRET_KEY": "k" * 30 + "9f8e7d6c5b4a3928170f1e2d3c4b5a69", "DATABASE_URL": "sqlite:///:memory:"}
    result = subprocess.run(
        [sys.executable, "-c", "import config.settings.production"],
        cwd=BACKEND_DIR, env=env, capture_output=True, text=True,
    )
    assert result.returncode == 0, result.stderr
