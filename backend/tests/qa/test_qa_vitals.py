import os, sys
from datetime import timedelta
from decimal import Decimal
import pytest
from django.core import mail
from django.utils import timezone

from tests.qa.qa_common import *  # noqa
from apps.health_logs.models import DangerAlert, BloodGlucoseLog, BloodPressureLog

pytestmark = pytest.mark.django_db
G = "/api/v1/health-logs/glucose/"
BP = "/api/v1/health-logs/bp/"


@pytest.fixture
def pc(client):
    u = make_patient()
    auth(client, u)
    client.user = u
    return client


@pytest.mark.parametrize("val,expected", [
    ("0.5", "HYPOGLYCEMIA"), ("3.8", "HYPOGLYCEMIA"), ("3.9", None), ("16.0", None), ("16.1", "HYPERGLYCEMIA"), ("60.0", "HYPERGLYCEMIA")])
def test_glucose_thresholds(pc, val, expected):
    r = pc.post(G, {"glucose_value_mmol": val, "reading_type": "FASTING"}, format="json")
    assert r.status_code == 201, r.content
    alerts = list(DangerAlert.objects.filter(patient=pc.user.patient_profile))
    got = alerts[0].alert_type if alerts else None
    assert got == expected, (val, got)
    if expected:
        a = alerts[0]
        assert "999" in a.instruction_text
        assert val in a.trigger_value
        assert BloodGlucoseLog.objects.get(id=r.data["id"]).is_danger
        assert any("URGENT" in m.subject for m in mail.outbox), [m.subject for m in mail.outbox]


@pytest.mark.parametrize("val", ["0.4", "60.1", "300", "-1"])
def test_glucose_physiological_rejects(pc, val):
    r = pc.post(G, {"glucose_value_mmol": val, "reading_type": "FASTING"}, format="json")
    assert r.status_code == 400, (val, r.status_code)
    assert DangerAlert.objects.count() == 0


@pytest.mark.parametrize("s,d,crisis", [(181, 90, True), (150, 121, True), (180, 120, False), (300, 100, True), (120, 80, False)])
def test_bp_crisis_or_rule(pc, s, d, crisis):
    r = pc.post(BP, {"systolic_mmHg": s, "diastolic_mmHg": d, "pulse_bpm": 80}, format="json")
    assert r.status_code == 201, r.content
    n = DangerAlert.objects.filter(alert_type="HYPERTENSIVE_CRISIS").count()
    assert (n == 1) == crisis, (s, d, n)
    if crisis:
        assert DangerAlert.objects.get().trigger_value == f"{s}/{d} mmHg"


@pytest.mark.parametrize("s,d", [(39, 80), (301, 100), (120, 29), (120, 201)])
def test_bp_physiological_rejects(pc, s, d):
    r = pc.post(BP, {"systolic_mmHg": s, "diastolic_mmHg": d}, format="json")
    assert r.status_code == 400, (s, d, r.status_code)
    assert DangerAlert.objects.count() == 0


def test_mgdl_field_converts(pc):
    r = pc.post(G, {"glucose_value_mgdl": "50", "reading_type": "FASTING"}, format="json")
    assert r.status_code == 201, r.content
    assert Decimal(r.data["glucose_value_mmol"]) == Decimal("2.8")
    assert DangerAlert.objects.get().alert_type == "HYPOGLYCEMIA"


@pytest.mark.parametrize("unit", ["mgdl", "mg/dL", "mg/dl", "MG_DL"])
def test_generic_value_with_unit_string(pc, unit):
    """LOG-1 mg/dL support via generic glucose_value + unit."""
    r = pc.post(G, {"glucose_value": "50", "unit": unit, "reading_type": "FASTING"}, format="json")
    stored = r.data.get("glucose_value_mmol") if r.status_code == 201 else None
    alerts = [a.alert_type for a in DangerAlert.objects.all()]
    assert r.status_code == 201 and Decimal(stored) == Decimal("2.8"), f"unit={unit!r}: status={r.status_code} stored={stored} alerts={alerts}"


def test_edit_vital_reevaluates_alert(pc):
    r = pc.post(G, {"glucose_value_mmol": "5.5", "reading_type": "FASTING"}, format="json")
    gid = r.data["id"]
    r2 = pc.patch(f"{G}{gid}/", {"glucose_value_mmol": "2.0"}, format="json")
    assert r2.status_code == 200, r2.content
    log = BloodGlucoseLog.objects.get(id=gid)
    assert log.glucose_value_mmol == Decimal("2.0")
    assert DangerAlert.objects.count() == 1 and log.is_danger, f"after edit to 2.0: alerts={DangerAlert.objects.count()} is_danger={log.is_danger}"


def test_edit_vital_down_clears_flag(pc):
    r = pc.post(G, {"glucose_value_mmol": "2.0", "reading_type": "FASTING"}, format="json")
    gid = r.data["id"]
    pc.patch(f"{G}{gid}/", {"glucose_value_mmol": "5.5"}, format="json")
    log = BloodGlucoseLog.objects.get(id=gid)
    assert not log.is_danger, f"value 5.5 still is_danger={log.is_danger}"


def test_patch_glucose_notes_only(pc):
    r = pc.post(G, {"glucose_value_mmol": "5.5", "reading_type": "FASTING"}, format="json")
    r2 = pc.patch(f"{G}{r.data['id']}/", {"notes": "after walk"}, format="json")
    assert r2.status_code == 200, f"PATCH notes only -> {r2.status_code} {r2.data}"


def test_edit_bp_reevaluates(pc):
    r = pc.post(BP, {"systolic_mmHg": 120, "diastolic_mmHg": 80}, format="json")
    r2 = pc.patch(f"{BP}{r.data['id']}/", {"systolic_mmHg": 200}, format="json")
    assert r2.status_code == 200
    assert DangerAlert.objects.count() == 1, f"BP edited to 200/80 -> alerts={DangerAlert.objects.count()}, is_crisis={BloodPressureLog.objects.get().is_crisis}"


def test_acknowledge_and_alert_context(pc):
    pc.post(G, {"glucose_value_mmol": "3.0", "reading_type": "FASTING"}, format="json")
    a = DangerAlert.objects.get()
    r = pc.get("/api/v1/health-logs/danger-alerts/")
    body = r.data["results"][0] if isinstance(r.data, dict) and "results" in r.data else r.data[0]
    pc.post(f"/api/v1/health-logs/danger-alerts/{a.id}/acknowledge/")
    a.refresh_from_db()
    assert a.is_acknowledged
    text = str(body)
    assert "3.9" in text, f"threshold rule not present in alert payload: {body}"


def test_vitals_summary_math(pc):
    now = timezone.now()
    for v, d in [("5.0", 1), ("7.0", 10), ("9.0", 40), ("12.0", 100)]:
        r = pc.post(G, {"glucose_value_mmol": v, "reading_type": "RANDOM", "recorded_at": (now - timedelta(days=d)).isoformat()}, format="json")
        assert r.status_code == 201
    pc.post(G, {"glucose_value_mmol": "3.0", "reading_type": "RANDOM", "recorded_at": (now - timedelta(days=2)).isoformat()}, format="json")
    pc.post(G, {"glucose_value_mmol": "17.0", "reading_type": "RANDOM", "recorded_at": (now - timedelta(days=3)).isoformat()}, format="json")
    pc.post(BP, {"systolic_mmHg": 190, "diastolic_mmHg": 100, "recorded_at": (now - timedelta(days=2)).isoformat()}, format="json")
    pc.post(BP, {"systolic_mmHg": 120, "diastolic_mmHg": 80, "recorded_at": (now - timedelta(days=5)).isoformat()}, format="json")
    r = pc.get("/api/v1/health-logs/vitals/summary/")
    d = r.data["data"]
    exp_7d = round((5.0 + 3.0 + 17.0) / 3, 1)              # 8.3
    exp_90d = round((5.0 + 7.0 + 9.0 + 3.0 + 17.0) / 5, 1)  # 8.2
    print("SUMMARY", {"seven_day_avg_glucose": d["seven_day_avg_glucose"], "avg_90": d["glucose"]["avg_90_days"],
                      "g_danger30": d["glucose"]["danger_count_30_days"], "crisis30": d["blood_pressure"]["crisis_count_30_days"],
                      "bp_avg": (d["blood_pressure"]["avg_systolic_90_days"], d["blood_pressure"]["avg_diastolic_90_days"]),
                      "keys_glucose": list(d["glucose"].keys())})
    problems = []
    if d["glucose"]["avg_90_days"] != exp_90d:
        problems.append(f"avg_90_days {d['glucose']['avg_90_days']} != {exp_90d}")
    if d["seven_day_avg_glucose"] != exp_7d:
        problems.append(f"seven_day_avg_glucose {d['seven_day_avg_glucose']} != {exp_7d}")
    if d["glucose"]["danger_count_30_days"] != 2:
        problems.append(f"glucose danger_count_30_days {d['glucose']['danger_count_30_days']} != 2")
    if d["blood_pressure"]["crisis_count_30_days"] != 1:
        problems.append(f"crisis_count_30_days {d['blood_pressure']['crisis_count_30_days']} != 1")
    if (d["blood_pressure"]["avg_systolic_90_days"], d["blood_pressure"]["avg_diastolic_90_days"]) != (155, 90):
        problems.append(f"bp avg != (155, 90)")
    if "avg_30_days" not in d["glucose"]:
        problems.append("no 30-day glucose average in summary (LOG-6 7/30/90)")
    assert not problems, problems


def test_summary_danger_count_after_ack(pc):
    pc.post(BP, {"systolic_mmHg": 190, "diastolic_mmHg": 100}, format="json")
    a = DangerAlert.objects.get()
    pc.post(f"/api/v1/health-logs/danger-alerts/{a.id}/acknowledge/")
    d = pc.get("/api/v1/health-logs/vitals/summary/").data["data"]
    assert d["blood_pressure"]["crisis_count_30_days"] == 1, f"30-day crisis count after acknowledging = {d['blood_pressure']['crisis_count_30_days']}"


def test_weight_bmi(pc):
    r = pc.post("/api/v1/health-logs/weight/", {"weight_kg": "70", "height_cm": "175"}, format="json")
    assert r.status_code == 201
    assert Decimal(str(r.data["bmi"])) == Decimal("22.9")
