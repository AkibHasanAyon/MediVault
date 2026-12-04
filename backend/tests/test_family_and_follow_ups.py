"""Family profiles API (T10.60) and follow-up tracking (T10.62)."""
from datetime import timedelta
from decimal import Decimal

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from tests.qa.qa_common import make_patient, make_doctor, make_clinic, auth
from apps.appointments.models import QueueEntry
from apps.health_logs.models import BloodGlucoseLog
from apps.patients.models import FamilyMember
from apps.prescriptions.models import Prescription

pytestmark = pytest.mark.django_db
FM = "/api/v1/patients/family-members/"


def test_family_crud_is_scoped_and_limited():
    patient, other = make_patient(), make_patient()
    pc = auth(APIClient(), patient)
    r = pc.post(FM, {"full_name": "Ayesha Ahmed", "relationship": "CHILD", "gender": "FEMALE", "date_of_birth": "2015-04-01"}, format="json")
    assert r.status_code == 201, r.content
    child_id = r.data["id"]
    assert [m["full_name"] for m in pc.get(FM).data] == ["Ayesha Ahmed"] or [m["full_name"] for m in pc.get(FM).data.get("results", [])] == ["Ayesha Ahmed"]
    assert auth(APIClient(), other).get(f"{FM}{child_id}/").status_code == 404
    assert pc.patch(f"{FM}{child_id}/", {"known_allergies": "Penicillin"}, format="json").data["known_allergies"] == "Penicillin"
    future = (timezone.localdate() + timedelta(days=2)).isoformat()
    assert pc.post(FM, {"full_name": "Baby", "relationship": "CHILD", "date_of_birth": future}, format="json").status_code == 400
    for i in range(7):
        assert pc.post(FM, {"full_name": f"Member {i}", "relationship": "OTHER"}, format="json").status_code == 201
    r = pc.post(FM, {"full_name": "Ninth", "relationship": "OTHER"}, format="json")
    assert r.status_code == 400 and "more than 8" in str(r.data)
    doctor = make_doctor()
    assert auth(APIClient(), doctor).post(FM, {"full_name": "X", "relationship": "OTHER"}, format="json").status_code == 403


def test_profile_with_records_cannot_be_deleted():
    patient = make_patient()
    pc = auth(APIClient(), patient)
    child = FamilyMember.objects.create(primary_account=patient.patient_profile, full_name="Child", relationship="CHILD")
    empty = FamilyMember.objects.create(primary_account=patient.patient_profile, full_name="Empty", relationship="OTHER")
    BloodGlucoseLog.objects.create(patient=patient.patient_profile, family_member=child, glucose_value_mmol=Decimal("5.5"),
                                   recorded_at=timezone.now())
    r = pc.delete(f"{FM}{child.id}/")
    assert r.status_code == 409 and r.data["code"] == "PROFILE_HAS_RECORDS"
    assert BloodGlucoseLog.objects.get().family_member_id == child.id  # nothing re-filed as the parent's
    assert pc.delete(f"{FM}{empty.id}/").status_code == 204


def _rx(doctor, patient, due_in_days, family_member=None):
    return Prescription.objects.create(
        doctor=doctor.doctor_profile, patient=patient.patient_profile, family_member=family_member,
        chief_complaints="Review", diagnosis="Type-2 Diabetes",
        follow_up_date=timezone.localdate() + timedelta(days=due_in_days), follow_up_notes="Review after 3 months",
    )


def test_patient_follow_ups_and_fulfilment():
    patient, doctor = make_patient(), make_doctor()
    _rx(doctor, patient, 3)
    pc = auth(APIClient(), patient)
    rows = pc.get("/api/v1/appointments/follow-ups/").data["data"]
    assert len(rows) == 1 and rows[0]["status"] == "DUE_SOON" and rows[0]["doctor_name"] == doctor.full_name
    assert rows[0]["booked_appointment"] is None
    clinic = make_clinic()
    QueueEntry.objects.create(clinic=clinic, doctor=doctor.doctor_profile, patient=patient.patient_profile, token_number=1,
                              queue_date=timezone.localdate() + timedelta(days=1), state=QueueEntry.State.DONE)
    assert pc.get("/api/v1/appointments/follow-ups/").data["data"] == []


def test_newer_prescription_replaces_older_follow_up():
    patient, doctor = make_patient(), make_doctor()
    old = _rx(doctor, patient, -10)
    Prescription.objects.filter(id=old.id).update(created_at=timezone.now() - timedelta(days=100))
    _rx(doctor, patient, 60)
    rows = auth(APIClient(), patient).get("/api/v1/appointments/follow-ups/").data["data"]
    assert [r["status"] for r in rows] == ["UPCOMING"]


def test_doctor_follow_ups_due_list():
    patient, doctor, other_doctor = make_patient(name="Due Patient"), make_doctor(), make_doctor()
    _rx(doctor, patient, -2)
    later = make_patient()
    _rx(doctor, later, 30)
    rows = auth(APIClient(), doctor).get("/api/v1/doctor/follow-ups/").data["data"]
    assert [(r["patient_name"], r["status"]) for r in rows] == [("Due Patient", "OVERDUE")]
    assert rows[0]["patient_phone"] == patient.phone_number
    assert auth(APIClient(), other_doctor).get("/api/v1/doctor/follow-ups/").data["data"] == []
    assert auth(APIClient(), patient).get("/api/v1/doctor/follow-ups/").status_code == 403


def test_patient_lists_default_to_own_profile():
    from apps.health_logs.models import DangerAlert
    from apps.medications.models import Medication
    patient = make_patient()
    pp = patient.patient_profile
    child = FamilyMember.objects.create(primary_account=pp, full_name="Child", relationship="CHILD")
    now = timezone.now()
    BloodGlucoseLog.objects.create(patient=pp, glucose_value_mmol=Decimal("6.0"), recorded_at=now)
    BloodGlucoseLog.objects.create(patient=pp, family_member=child, glucose_value_mmol=Decimal("2.5"), recorded_at=now)
    Medication.objects.create(patient=pp, family_member=child, name="Child Syrup", strength="5 ml", dosage_pattern="1+0+1",
                              start_date=timezone.localdate(), review_status="CONFIRMED")
    pc = auth(APIClient(), patient)
    rows = lambda url: (lambda d: d.get("results", d) if isinstance(d, dict) else d)(pc.get(url).data)
    assert [str(r["glucose_value_mmol"]) for r in rows("/api/v1/health-logs/glucose/")] == ["6.0"]
    assert [str(r["glucose_value_mmol"]) for r in rows(f"/api/v1/health-logs/glucose/?family_member_id={child.id}")] == ["2.5"]
    assert len(rows("/api/v1/health-logs/glucose/?family_member_id=all")) == 2
    assert rows("/api/v1/medications/") == []
    assert [m["name"] for m in rows(f"/api/v1/medications/?family_member_id={child.id}")] == ["Child Syrup"]
    # The child's low reading raised an alert; it is not in the parent's own list but can still be acknowledged.
    alert = DangerAlert.objects.get(family_member=child)
    assert rows("/api/v1/health-logs/danger-alerts/") == []
    assert pc.post(f"/api/v1/health-logs/danger-alerts/{alert.id}/acknowledge/").status_code == 200


def test_booking_for_a_family_member_fulfils_their_follow_up_booking():
    from apps.clinics.models import ClinicDoctorAssociation
    patient, doctor, stranger = make_patient(), make_doctor(), make_patient()
    clinic = make_clinic()
    ClinicDoctorAssociation.objects.create(clinic=clinic, doctor=doctor.doctor_profile, session_days="Sat",
                                           session_start_time="17:00", session_end_time="21:00")
    child = FamilyMember.objects.create(primary_account=patient.patient_profile, full_name="Child", relationship="CHILD")
    foreign = FamilyMember.objects.create(primary_account=stranger.patient_profile, full_name="Other", relationship="CHILD")
    _rx(doctor, patient, 5, family_member=child)
    pc = auth(APIClient(), patient)
    body = {"doctor": str(doctor.doctor_profile.id), "clinic": str(clinic.id),
            "scheduled_date": str(timezone.localdate() + timedelta(days=5))}
    assert pc.post("/api/v1/appointments/", dict(body, family_member=str(foreign.id)), format="json").status_code == 400
    r = pc.post("/api/v1/appointments/", dict(body, family_member=str(child.id)), format="json")
    assert r.status_code == 201 and r.data["family_member_name"] == "Child"
    rows = pc.get("/api/v1/appointments/follow-ups/").data["data"]
    assert rows[0]["family_member_name"] == "Child" and rows[0]["booked_appointment"]["id"] == r.data["id"]


def test_same_day_appointment_does_not_count_as_follow_up_booking():
    from apps.appointments.models import Appointment
    patient, doctor = make_patient(), make_doctor()
    clinic = make_clinic()
    Appointment.objects.create(patient=patient.patient_profile, doctor=doctor.doctor_profile, clinic=clinic,
                               scheduled_date=timezone.localdate())
    _rx(doctor, patient, 30)
    rows = auth(APIClient(), patient).get("/api/v1/appointments/follow-ups/").data["data"]
    assert rows[0]["booked_appointment"] is None


def test_pre_visit_summary_uses_only_that_persons_readings():
    from apps.clinics.models import ClinicDoctorAssociation
    patient, doctor = make_patient(), make_doctor()
    clinic = make_clinic()
    ClinicDoctorAssociation.objects.create(clinic=clinic, doctor=doctor.doctor_profile, session_days="Sat",
                                           session_start_time="17:00", session_end_time="21:00")
    child = FamilyMember.objects.create(primary_account=patient.patient_profile, full_name="Child", relationship="CHILD")
    now = timezone.now()
    BloodGlucoseLog.objects.create(patient=patient.patient_profile, glucose_value_mmol=Decimal("12.0"), recorded_at=now)
    BloodGlucoseLog.objects.create(patient=patient.patient_profile, family_member=child, glucose_value_mmol=Decimal("5.0"), recorded_at=now)
    pc = auth(APIClient(), patient)
    appt = pc.post("/api/v1/appointments/", {"doctor": str(doctor.doctor_profile.id), "clinic": str(clinic.id), "family_member": str(child.id),
                                             "scheduled_date": str(timezone.localdate() + timedelta(days=1))}, format="json").data
    brief = pc.post(f"/api/v1/appointments/{appt['id']}/pre-summary/", {"primary_concern": "Check-up", "reported_symptoms": "None"},
                    format="json").data["data"]["ai_synthesized_brief"]
    assert "5.0 mmol/L" in brief and "12.0" not in brief
