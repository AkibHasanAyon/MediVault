"""Regression tests for the queue state machine, follow-up parsing and vitals summary scoping."""
from datetime import date, timedelta
from decimal import Decimal

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from tests.qa.qa_common import make_patient, make_doctor, make_clinic, make_assistant, auth
from apps.appointments.models import QueueEntry, QueueStateChange
from apps.appointments.services.queue_state import ALLOWED_TRANSITIONS
from apps.clinics.models import ClinicDoctorAssociation
from apps.health_logs.models import BloodGlucoseLog
from apps.patients.models import FamilyMember
from apps.prescriptions.services.follow_up_service import parse_follow_up_date

pytestmark = pytest.mark.django_db
ASSIGN = "/api/v1/assistant/queue/assign-token/"


@pytest.fixture
def desk():
    clinic = make_clinic()
    doctor = make_doctor()
    ClinicDoctorAssociation.objects.create(
        clinic=clinic, doctor=doctor.doctor_profile, session_days="Sat",
        session_start_time="17:00", session_end_time="21:00",
    )
    assistant = make_assistant(clinic)
    return dict(clinic=clinic, doctor=doctor, ac=auth(APIClient(), assistant), dc=auth(APIClient(), doctor))


def _issue(desk, phone):
    r = desk["ac"].post(ASSIGN, {
        "patient_phone": phone, "patient_name": "Walk In",
        "doctor_id": str(desk["doctor"].doctor_profile.id), "clinic_id": str(desk["clinic"].id),
    }, format="json")
    assert r.status_code == 201, r.content
    return QueueEntry.objects.get(id=r.data["data"]["id"])


def test_done_is_terminal():
    assert ALLOWED_TRANSITIONS[QueueEntry.State.DONE] == set()


def test_undo_call_in_writes_audit_row(desk):
    entry = _issue(desk, "01710000001")
    desk["dc"].post("/api/v1/doctor/queue/call-next/", {}, format="json")
    entry.refresh_from_db()
    called_at = entry.called_at
    r = desk["ac"].patch(f"/api/v1/assistant/queue/{entry.id}/status/", {"state": "WAITING"}, format="json")
    assert r.status_code == 200
    undo = QueueStateChange.objects.get(entry=entry, is_undo=True)
    assert (undo.from_state, undo.to_state) == ("CALLED_IN", "WAITING")
    assert undo.previous_called_at == called_at
    assert undo.changed_by is not None


def test_assistant_cannot_call_second_patient(desk):
    first = _issue(desk, "01710000002")
    second = _issue(desk, "01710000003")
    assert desk["ac"].patch(f"/api/v1/assistant/queue/{first.id}/status/", {"state": "CALLED_IN"}, format="json").status_code == 200
    r = desk["ac"].patch(f"/api/v1/assistant/queue/{second.id}/status/", {"state": "CALLED_IN"}, format="json")
    assert r.status_code == 409
    assert first.token_display in r.data["error"]


def test_appointment_cannot_be_checked_in_twice(desk):
    from apps.appointments.models import Appointment
    entry = _issue(desk, "01710000004")
    appt = Appointment.objects.create(
        patient=entry.patient, doctor=desk["doctor"].doctor_profile, clinic=desk["clinic"],
        scheduled_date=timezone.localdate(),
    )
    body = {"patient_phone": "01710000004", "doctor_id": str(desk["doctor"].doctor_profile.id),
            "clinic_id": str(desk["clinic"].id), "appointment_id": str(appt.id)}
    assert desk["ac"].post(ASSIGN, body, format="json").status_code == 201
    assert desk["ac"].post(ASSIGN, body, format="json").status_code == 409


@pytest.mark.parametrize("notes,expected", [
    ("Review after 3 months", date(2027, 2, 28)),
    ("follow up in 2 weeks", date(2026, 12, 14)),
    ("৩ মাস পর আসবেন", date(2027, 2, 28)),
    ("come back after a month", date(2026, 12, 30)),
    ("take 2 more tablets", None),
    ("Review as needed", None),
])
def test_parse_follow_up_date(notes, expected):
    assert parse_follow_up_date(notes, date(2026, 11, 30)) == expected


def test_vitals_summary_excludes_family_members():
    user = make_patient()
    patient = user.patient_profile
    child = FamilyMember.objects.create(primary_account=patient, full_name="Child", relationship="CHILD")
    now = timezone.now()
    BloodGlucoseLog.objects.create(patient=patient, glucose_value_mmol=Decimal("6.0"), recorded_at=now - timedelta(days=1))
    BloodGlucoseLog.objects.create(patient=patient, family_member=child, glucose_value_mmol=Decimal("14.0"), recorded_at=now - timedelta(days=1))
    client = auth(APIClient(), user)
    own = client.get("/api/v1/health-logs/vitals/summary/").data["data"]
    assert own["glucose"]["avg_7_days"] == 6.0
    childs = client.get(f"/api/v1/health-logs/vitals/summary/?family_member_id={child.id}").data["data"]
    assert childs["glucose"]["avg_7_days"] == 14.0
