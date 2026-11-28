import os, sys, threading
from datetime import timedelta, datetime, time
from unittest import mock
import pytest
from django.core import mail
from django.utils import timezone
from rest_framework.test import APIClient

from tests.qa.qa_common import *  # noqa
from apps.accounts.models import User
from apps.appointments.models import QueueEntry
from apps.clinics.models import ClinicDoctorAssociation

pytestmark = pytest.mark.django_db
ASSIGN = "/api/v1/assistant/queue/assign-token/"
SUMMARY = "/api/v1/assistant/queue/daily-summary/"


@pytest.fixture
def q():
    c = make_clinic()
    d = make_doctor()
    ClinicDoctorAssociation.objects.create(clinic=c, doctor=d.doctor_profile, session_days="Sat", session_start_time="17:00", session_end_time="21:00")
    a = make_assistant(c)
    return dict(c=c, d=d, a=a, ac=auth(APIClient(), a), dc=auth(APIClient(), d))


def assign(q, phone, name="Walk In", doctor=None):
    return q["ac"].post(ASSIGN, {"patient_phone": phone, "patient_name": name, "doctor_id": str((doctor or q["d"]).doctor_profile.id),
                                 "clinic_id": str(q["c"].id)}, format="json")


def test_token_sequence_and_format(q):
    toks = [assign(q, f"0171000000{i}").data["data"]["token_display"] for i in range(3)]
    d2 = make_doctor()
    ClinicDoctorAssociation.objects.create(clinic=q["c"], doctor=d2.doctor_profile, session_days="Sat", session_start_time="17:00", session_end_time="21:00")
    other = assign(q, "01710000009", doctor=d2).data["data"]["token_display"]
    tomorrow = timezone.now() + timedelta(days=1)
    with mock.patch("django.utils.timezone.now", return_value=tomorrow):
        nxt = assign(q, "01710000008").data["data"]["token_display"]
    assert toks == ["A-001", "A-002", "A-003"] and other == "A-001" and nxt == "A-001", (toks, other, nxt)


@pytest.mark.parametrize("typed", ["01712345678", "017-1234-5678", "+8801712345678", "017 1234 5678"])
def test_walkin_phone_lookup_no_duplicate(q, typed):
    existing = User.objects.create_user(phone_number="+8801712345678", full_name="Rahim", role=User.Role.PATIENT)
    r = assign(q, typed, name="Someone Else")
    assert r.status_code == 201, r.content
    assert User.objects.filter(full_name__in=["Rahim", "Someone Else"]).count() == 1
    assert r.data["data"]["patient"] == existing.patient_profile.id


def test_walkin_phone_8801_without_plus(q):
    r = assign(q, "8801712345678")
    assert r.status_code == 201, f"'8801712345678' -> {r.status_code} {r.data}"


def _entry(q, state):
    r = assign(q, f"0171{len(QueueEntry.objects.all()):07d}")
    e = QueueEntry.objects.get(id=r.data["data"]["id"])
    QueueEntry.objects.filter(id=e.id).update(state=state)
    return e


@pytest.mark.parametrize("src,dst", [("DONE", "WAITING"), ("NO_SHOW", "IN_CHAMBER"), ("WAITING", "DONE"), ("DONE", "CALLED_IN")])
def test_illegal_transitions_assistant(q, src, dst):
    e = _entry(q, src)
    r = q["ac"].patch(f"/api/v1/assistant/queue/{e.id}/status/", {"state": dst}, format="json")
    assert r.status_code in (400, 409), f"{src}->{dst} via assistant -> {r.status_code}, now {QueueEntry.objects.get(id=e.id).state}"


def test_illegal_transition_doctor_recall_done(q):
    e = _entry(q, "DONE")
    r = q["dc"].post(f"/api/v1/doctor/queue/{e.id}/call-in/")
    assert r.status_code in (400, 409), f"doctor call-in on DONE -> {r.status_code}, now {QueueEntry.objects.get(id=e.id).state}"


def test_doctor_finish_from_waiting(q):
    e = _entry(q, "WAITING")
    r = q["dc"].post(f"/api/v1/doctor/queue/{e.id}/finish-consultation/")
    assert r.status_code in (400, 409), f"finish-consultation on WAITING -> {r.status_code}"


def test_undo_call_in(q):
    e = _entry(q, "WAITING")
    q["dc"].post("/api/v1/doctor/queue/call-next/", {}, format="json")
    e.refresh_from_db()
    assert e.state == "CALLED_IN" and e.called_at
    r = q["ac"].patch(f"/api/v1/assistant/queue/{e.id}/status/", {"state": "WAITING"}, format="json")
    assert r.status_code == 200
    e.refresh_from_db()
    print("UNDO", e.state, e.called_at)
    assert e.called_at is None, f"after Undo Call-In, called_at still {e.called_at} (no undo audit record; wait-time metric will use the undone call)"


def test_call_next_order_and_single_called(q):
    e1 = _entry(q, "SKIPPED")
    e2 = _entry(q, "WAITING")
    e3 = _entry(q, "WAITING")
    r = q["dc"].post("/api/v1/doctor/queue/call-next/", {}, format="json")
    assert r.data["data"]["token_display"] == e2.token_display
    r2 = q["dc"].post("/api/v1/doctor/queue/call-next/", {}, format="json")
    called = list(QueueEntry.objects.filter(state="CALLED_IN").values_list("token_display", flat=True))
    assert len(called) == 1, f"two patients simultaneously CALLED_IN: {called}"


def _set_times(e, created, called=None, completed=None, state=None):
    base = timezone.make_aware(datetime.combine(timezone.localdate(), time(0, 0)))
    upd = {"created_at": base + created}
    if called is not None:
        upd["called_at"] = base + called
    if completed is not None:
        upd["completed_at"] = base + completed
    if state:
        upd["state"] = state
    QueueEntry.objects.filter(id=e.id).update(**upd)


def test_daily_summary_math(q):
    m = lambda x: timedelta(minutes=x)
    e1, e2, e3, e4 = [_entry(q, "WAITING") for _ in range(4)]
    _set_times(e1, m(600), m(620), m(635), "DONE")    # wait 20, consult 15
    _set_times(e2, m(605), m(645), m(665), "DONE")    # wait 40, consult 20
    _set_times(e3, m(610))
    _set_times(e4, m(612), state="NO_SHOW")
    r = q["ac"].get(SUMMARY)
    met = r.data["metrics"]
    print("SUMMARY", met)
    assert (met["total_registered"], met["total_completed"], met["total_no_show"]) == (4, 2, 1)
    assert met["avg_wait_minutes"] == 30.0 and met["avg_consultation_minutes"] == 17.5 and met["no_show_rate_percent"] == 25.0


def test_daily_summary_unavailable_when_timestamps_missing(q):
    e1 = _entry(q, "WAITING")
    QueueEntry.objects.filter(id=e1.id).update(state="DONE", called_at=None, completed_at=timezone.now())
    met = q["ac"].get(SUMMARY).data["metrics"]
    assert met["avg_consultation_minutes"] in (None, "Unavailable"), f"AS-8: 1 DONE visit with no called_at -> avg_consultation_minutes={met['avg_consultation_minutes']!r}, avg_wait={met['avg_wait_minutes']!r}"


def test_wait_estimate_uses_completed_average(q):
    m = lambda x: timedelta(minutes=x)
    e1 = _entry(q, "WAITING")
    _set_times(e1, m(0), m(1), m(21), "DONE")   # 20-minute consult
    _entry(q, "WAITING")
    r = assign(q, "01799999999")
    assert r.data["estimated_wait_minutes"] >= 15, f"AS-4: 1 waiting ahead, avg consult 20 min -> estimate {r.data['estimated_wait_minutes']} min"


def test_token_issue_notifies_patient(q):
    User.objects.create_user(phone_number="+8801755555555", full_name="Has Email", role=User.Role.PATIENT, email="he@qa.test")
    mail.outbox.clear()
    assign(q, "01755555555")
    assert len(mail.outbox) == 1, f"AS-7 / §6: token issued, notifications sent={len(mail.outbox)}"


def test_concurrent_token_assignment_simulated(q):
    """Deterministic interleaving: second request reads Max(token) before first commits (stale read)."""
    assign(q, "01711111111")
    from django.db.models.query import QuerySet
    real = QuerySet.aggregate

    def stale(self, *a, **k):
        res = real(self, *a, **k)
        if "token_number__max" in res:
            res["token_number__max"] = 0
        return res
    with mock.patch.object(QuerySet, "aggregate", stale):
        try:
            r = assign(q, "01722222222")
            st = r.status_code
        except Exception as exc:
            st = f"500 {type(exc).__name__}: {str(exc)[:100]}"
    assert st in (201, 409), f"racing token assignment -> {st}"
