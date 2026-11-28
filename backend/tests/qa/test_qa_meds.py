import os, sys
from datetime import timedelta, datetime, time
from unittest import mock
from zoneinfo import ZoneInfo
import pytest
from django.core import mail
from django.utils import timezone

from tests.qa.qa_common import *  # noqa
from apps.medications.models import Medication, MedicationReminder, MedicationAdherence
from apps.medications.tasks import dispatch_scheduled_medication_reminders

pytestmark = pytest.mark.django_db
M = "/api/v1/medications/"
DHAKA = ZoneInfo("Asia/Dhaka")


@pytest.fixture
def pc(client):
    u = make_patient()
    auth(client, u)
    client.user = u
    return client


def _create(pc, pattern="1+0+1", **kw):
    payload = {"name": kw.pop("name", "Metfo"), "strength": "500mg", "dosage_pattern": pattern,
               "start_date": str(timezone.localdate() - timedelta(days=10))}
    payload.update(kw)
    r = pc.post(M, payload, format="json")
    assert r.status_code == 201, r.content
    return r.data


@pytest.mark.parametrize("pattern,expected", [
    ("1+0+1", ["08:00:00", "21:00:00"]), ("0+0+1", ["21:00:00"]), ("1+1+1", ["08:00:00", "14:00:00", "21:00:00"]),
    ("1+0", ["08:00:00"]), ("0+1", ["21:00:00"]), ("1+0+0+1", ["08:00:00", "22:00:00"]), ("0+0+0", [])])
def test_schedule_builder_patterns(pc, pattern, expected):
    d = _create(pc, pattern)
    times = sorted(r["reminder_time"] for r in d["reminders"])
    assert times == expected, f"pattern {pattern}: reminders {times}"


@pytest.mark.parametrize("payload,expect_status", [
    ({"action": "TAKEN"}, 200), ({"action": "SNOOZED"}, 200), ({"action": "SKIPPED", "reason": "nausea"}, 200),
    ({"action": "SKIPPED"}, 400), ({"action": "FOO"}, 400), ({"action": "taken"}, 400)])
def test_reminder_action_validation(pc, payload, expect_status):
    d = _create(pc)
    rid = d["reminders"][0]["id"]
    r = pc.post(f"{M}reminders/{rid}/action/", payload, format="json")
    stored = list(MedicationAdherence.objects.values_list("action", "skip_reason"))
    assert r.status_code == expect_status, f"{payload} -> {r.status_code}; stored={stored}"


def test_record_adherence_skip_requires_reason(pc):
    d = _create(pc)
    r = pc.post(f"{M}{d['id']}/record-adherence/", {"action": "SKIPPED"}, format="json")
    assert r.status_code == 400, f"SKIPPED without reason -> {r.status_code}"


def test_taken_decrements_refill_and_double_tap(pc):
    d = _create(pc, refill_remaining_doses=20)
    rid = d["reminders"][0]["id"]
    pc.post(f"{M}reminders/{rid}/action/", {"action": "TAKEN"}, format="json")
    pc.post(f"{M}reminders/{rid}/action/", {"action": "TAKEN"}, format="json")
    med = Medication.objects.get(id=d["id"])
    n = MedicationAdherence.objects.filter(reminder_id=rid).count()
    assert med.refill_remaining_doses == 19 and n == 1, f"same slot TAKEN twice -> refill {med.refill_remaining_doses}, adherence rows {n}"


def test_adherence_percentage_formula(pc):
    """MED-5: taken / scheduled over completed days, today excluded."""
    d = _create(pc, start_date=str(timezone.localdate() - timedelta(days=3)))
    med = Medication.objects.get(id=d["id"])
    r_m, r_n = list(med.reminders.order_by("reminder_time"))
    today = timezone.localdate()

    def at(day_off, rem):
        return timezone.make_aware(datetime.combine(today - timedelta(days=day_off), rem.reminder_time))
    MedicationAdherence.objects.create(medication=med, reminder=r_m, action="TAKEN", scheduled_time=at(3, r_m))
    MedicationAdherence.objects.create(medication=med, reminder=r_n, action="TAKEN", scheduled_time=at(3, r_n))
    MedicationAdherence.objects.create(medication=med, reminder=r_m, action="TAKEN", scheduled_time=at(2, r_m))
    MedicationAdherence.objects.create(medication=med, reminder=r_n, action="SKIPPED", skip_reason="x", scheduled_time=at(2, r_n))
    # day -1: nothing logged (2 missed doses)
    MedicationAdherence.objects.create(medication=med, reminder=r_m, action="TAKEN", scheduled_time=at(0, r_m) if at(0, r_m) < timezone.now() else timezone.now())
    r = pc.get(f"{M}adherence-stats/?medication_id={d['id']}")
    pct = r.data["data"]["adherence_percentage"]
    # completed days -3,-2,-1 => scheduled 6, taken 3 => 50.0
    assert pct == 50.0, f"adherence={pct} (data={r.data['data']}); expected 3/6 = 50.0"


def test_adherence_no_data_shows_100(pc):
    r = pc.get(f"{M}adherence-stats/")
    pct = r.data["data"]["overall_adherence_percentage"]
    assert pct is None or pct == "Unavailable", f"no medications/no logs -> adherence {pct}"


def test_refill_alert_at_5_days(pc):
    d = _create(pc, refill_remaining_doses=11)  # 2 doses/day
    rid = d["reminders"][0]["id"]
    mail.outbox.clear()
    r = pc.post(f"{M}reminders/{rid}/action/", {"action": "TAKEN"}, format="json")
    assert r.data["refill_remaining_doses"] == 10
    keys = set(r.data.keys())
    med = pc.get(f"{M}{d['id']}/").data
    flagged = any("refill" in k and k != "refill_remaining_doses" for k in list(keys) + list(med.keys())) or len(mail.outbox) > 0
    assert flagged, f"10 doses left at 2/day (=5 days): response keys={sorted(keys)}, emails={len(mail.outbox)}"


def test_today_schedule_and_end_date(pc):
    d = _create(pc, "1+0+1")
    ended = _create(pc, "1+0+0", name="OldAntibiotic", start_date=str(timezone.localdate() - timedelta(days=10)),
                    end_date=str(timezone.localdate() - timedelta(days=3)))
    rid = d["reminders"][0]["id"]
    pc.post(f"{M}reminders/{rid}/action/", {"action": "TAKEN"}, format="json")
    r = pc.get(f"{M}today/")
    names = [s["medication_name"] for s in r.data["doses"]]
    statuses = {(s["medication_name"], s["reminder_time"]): s["status"] for s in r.data["doses"]}
    print("TODAY", statuses, r.data["adherence_percentage"])
    assert statuses[("Metfo", "08:00 AM")] == "TAKEN"
    assert "OldAntibiotic" not in names, f"medication ended {ended['end_date']} still in today/ schedule: {statuses}"


def _run_at(hh, mm):
    fake = datetime.combine(timezone.localdate(), time(hh, mm), tzinfo=DHAKA)
    with mock.patch("django.utils.timezone.now", return_value=fake):
        return dispatch_scheduled_medication_reminders()


def test_reminder_dispatch_midnight_and_boundaries(pc):
    med = Medication.objects.create(patient=pc.user.patient_profile, name="NightMed", strength="5mg", dosage_pattern="custom",
                                    start_date=timezone.localdate() - timedelta(days=5))
    for t in [time(23, 55), time(0, 0), time(0, 5), time(8, 0), time(8, 7)]:
        MedicationReminder.objects.create(medication=med, reminder_time=t, label=str(t))
    sends = {}
    for hh, mm in [(23, 45), (0, 0), (0, 15), (7, 45), (8, 0), (8, 15)]:
        mail.outbox.clear()
        n = _run_at(hh, mm)
        sends[f"{hh:02d}:{mm:02d}"] = n
    print("DISPATCH_COUNTS", sends)
    # expected: each of 5 reminders exactly once across a 15-min beat cadence
    total = sum(sends.values())
    assert sends["00:00"] >= 1 and total == 5, f"per-run sends={sends} (total {total}, expected 5: 23:55,00:00,00:05,08:00,08:07 once each)"


def test_reminder_dispatch_respects_end_date(pc):
    med = Medication.objects.create(patient=pc.user.patient_profile, name="Finished", strength="5mg", dosage_pattern="1",
                                    start_date=timezone.localdate() - timedelta(days=20), end_date=timezone.localdate() - timedelta(days=5))
    MedicationReminder.objects.create(medication=med, reminder_time=time(8, 0))
    fut = Medication.objects.create(patient=pc.user.patient_profile, name="NotStarted", strength="5mg", dosage_pattern="1",
                                    start_date=timezone.localdate() + timedelta(days=5))
    MedicationReminder.objects.create(medication=fut, reminder_time=time(8, 0))
    n = _run_at(8, 0)
    subjects = [m.subject for m in mail.outbox]
    assert n == 0, f"ended/not-started meds reminded: {subjects}"
