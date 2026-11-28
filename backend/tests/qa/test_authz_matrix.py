"""
Actor x endpoint authorization matrix against P1's objects.

Each (case, actor) runs in a fresh fixture world. A row is a VIOLATION when the actor is not in
the case's `allowed` set and either (a) P1 marker data appears in the response body, or
(b) the target state snapshot changed. Rows where an allowed actor is refused are recorded as
"over-restricted" (informational only).

Run:  see README line at top of report; results -> results_matrix.json
"""
import pytest
from django.core.cache import cache
from django.utils import timezone

from tests.qa.authz_world import ACTORS, build_world, client_for, call, write_results

ALL = set(ACTORS)
RESULTS = []


@pytest.fixture(autouse=True)
def _guards(settings):
    settings.OPENAI_API_KEY = ""
    settings.GOOGLE_API_KEY = ""
    cache.clear()  # throttle + brief cache isolation
    yield
    cache.clear()


@pytest.fixture(scope="module", autouse=True)
def _dump():
    yield
    write_results("matrix", RESULTS)


def M():
    from apps import documents, medications  # noqa
    from apps.documents.models import MedicalDocument, DocumentEntity
    from apps.health_logs.models import BloodGlucoseLog, BloodPressureLog, SymptomNote, DangerAlert
    from apps.medications.models import Medication, MedicationAdherence
    from apps.prescriptions.models import Prescription
    from apps.appointments.models import Appointment, QueueEntry, PreAppointmentSummary
    from apps.ai_services.models import AIConversation, AIMessage
    from apps.sharing.models import ConsultationShare
    return locals()


def exists(model, pk):
    o = model.all_objects.filter(pk=pk).first()
    return bool(o and not o.is_deleted)


def snap_doc(w):
    m = M(); d = m["MedicalDocument"].all_objects.filter(pk=w.p1.doc.pk).first()
    if not d:
        return "GONE"
    return (d.is_deleted, d.title, d.user_confirmed, d.processing_status,
            m["DocumentEntity"].all_objects.filter(document_id=d.pk).count())


def _f(model, pk, *fields):
    o = model.all_objects.filter(pk=pk).first()
    if not o:
        return "GONE"
    return tuple(getattr(o, f) for f in ("is_deleted",) + fields)


def qe_ids(w, *names):
    return [str(getattr(w, n).id) for n in names]


def assistant_today_markers(w, actor):
    if actor == "A1":
        return qe_ids(w, "qe_p1_c2")
    if actor == "A2":
        return qe_ids(w, "qe_p1_c1", "qe_p2_c1")
    return qe_ids(w, "qe_p1_c1", "qe_p1_c2", "qe_p2_c1")


def pdf_leak(w, actor, status, body, ctype):
    return status == 200 and ("pdf" in ctype or "P1REPORTPDF" in body)


# ---------------------------------------------------------------------------------------------
# case = (id, method, url(w), data(w)|None, allowed:set, markers:"clinical"|"identity"|callable|None,
#         snapshot(w)|None, custom_leak|None)
P1R = {"P1", "STAFF"}
P1D1R = {"P1", "D1", "STAFF"}
D1Q = {"D1", "D1_EXP", "D1_REV"}  # D1's own chamber queue: not share-dependent
RX_READERS = {"P1", "D1", "D1_EXP", "D1_REV", "STAFF"}  # D1 is the prescription's author


def C(id, method, url, data=None, allowed=frozenset(), markers="clinical", snap=None, leak=None):
    return dict(id=id, method=method, url=url, data=data, allowed=set(allowed), markers=markers, snap=snap, leak=leak)


def cases():
    m = None  # models resolved lazily inside lambdas
    L = []
    # ---- auth
    L += [C("auth.me.GET", "GET", lambda w: "/api/v1/auth/me/", allowed=P1R, markers="identity"),
          C("auth.profile.GET", "GET", lambda w: "/api/v1/auth/profile/", allowed=P1R, markers="identity")]
    # ---- documents
    doc = lambda w: f"/api/v1/documents/{w.p1.doc.id}/"
    L += [C("documents.list", "GET", lambda w: "/api/v1/documents/", allowed=P1D1R),
          C("documents.timeline", "GET", lambda w: "/api/v1/documents/timeline/", allowed=P1D1R),
          C("documents.retrieve", "GET", doc, allowed=P1D1R),
          C("documents.PATCH", "PATCH", doc, lambda w: {"title": "HACKED"}, P1R, snap=snap_doc),
          C("documents.PUT", "PUT", doc, lambda w: {"title": "HACKED", "document_type": "OTHER",
                                                   "document_date": "2020-01-01"}, P1R, snap=snap_doc),
          C("documents.DELETE", "DELETE", doc, None, P1R, snap=snap_doc),
          C("documents.review", "PATCH", lambda w: doc(w) + "review/", lambda w: {"title": "REVIEWED"}, {"P1"}, snap=snap_doc),
          C("documents.confirm", "POST", lambda w: doc(w) + "confirm/", None, {"P1"}, snap=snap_doc),
          C("documents.retry", "POST", lambda w: doc(w) + "retry/", None, {"P1"}, snap=snap_doc)]
    # ---- health logs
    for alias, attr, model in (("glucose", "glucose", "BloodGlucoseLog"), ("blood-pressure", "bp", "BloodPressureLog")):
        u = (lambda a, at: (lambda w: f"/api/v1/health-logs/{a}/{getattr(w.p1, at).id}/"))(alias, attr)
        sn = (lambda mo, at: (lambda w: _f(M()[mo], getattr(w.p1, at).pk, "updated_at")))(model, attr)
        L += [C(f"health.{alias}.list", "GET", (lambda a: lambda w: f"/api/v1/health-logs/{a}/")(alias), allowed=P1D1R),
              C(f"health.{alias}.retrieve", "GET", u, allowed=P1D1R),
              C(f"health.{alias}.PATCH", "PATCH", u, (lambda a: (lambda w: {"notes": "HACKED", "glucose_value_mmol": "6.1"} if a == "glucose" else {"systolic_mmHg": 119, "diastolic_mmHg": 79}))(alias), {"P1"}, snap=sn),
              C(f"health.{alias}.DELETE", "DELETE", u, None, {"P1"}, snap=sn)]
    L += [C("health.weight.list", "GET", lambda w: "/api/v1/health-logs/weight/", allowed=P1D1R),
          C("health.symptoms.list", "GET", lambda w: "/api/v1/health-logs/symptoms/", allowed=P1D1R),
          C("health.symptoms.DELETE", "DELETE", lambda w: f"/api/v1/health-logs/symptoms/{w.p1.symptom.id}/", None, {"P1"},
            snap=lambda w: _f(M()["SymptomNote"], w.p1.symptom.pk)),
          C("health.summary", "GET", lambda w: "/api/v1/health-logs/summary/", allowed=P1D1R),
          C("health.alerts.list", "GET", lambda w: "/api/v1/health-logs/danger-alerts/", allowed=P1D1R),
          C("health.alerts.retrieve", "GET", lambda w: f"/api/v1/health-logs/danger-alerts/{w.p1.alert.id}/", allowed=P1D1R),
          C("health.alerts.acknowledge", "POST", lambda w: f"/api/v1/health-logs/danger-alerts/{w.p1.alert.id}/acknowledge/",
            None, {"P1"}, snap=lambda w: _f(M()["DangerAlert"], w.p1.alert.pk, "is_acknowledged"))]
    # ---- medications
    med = lambda w: f"/api/v1/medications/{w.p1.med.id}/"
    med_snap = lambda w: (_f(M()["Medication"], w.p1.med.pk, "name", "refill_remaining_doses"),
                          M()["MedicationAdherence"].all_objects.filter(medication_id=w.p1.med.pk).count())
    L += [C("medications.list", "GET", lambda w: "/api/v1/medications/", allowed=P1D1R),
          C("medications.retrieve", "GET", med, allowed=P1D1R),
          C("medications.today", "GET", lambda w: "/api/v1/medications/today/", allowed=P1D1R),
          C("medications.adherence-stats", "GET", lambda w: f"/api/v1/medications/adherence-stats/?medication_id={w.p1.med.id}",
            allowed=P1D1R, markers=lambda w, a: ["P1MEDWarfex"]),
          C("medications.PATCH", "PATCH", med, lambda w: {"name": "HACKED"}, {"P1"}, snap=med_snap),
          C("medications.DELETE", "DELETE", med, None, {"P1"}, snap=med_snap),
          C("medications.record-adherence", "POST", lambda w: med(w) + "record-adherence/", lambda w: {"action": "TAKEN"}, {"P1"}, snap=med_snap),
          C("medications.reminder-action", "POST", lambda w: f"/api/v1/medications/reminders/{w.p1.reminder.id}/action/",
            lambda w: {"action": "TAKEN"}, {"P1"}, snap=med_snap)]
    # ---- prescriptions
    rx = lambda w: f"/api/v1/prescriptions/{w.p1.rx.id}/"
    rx_snap = lambda w: _f(M()["Prescription"], w.p1.rx.pk, "chief_complaints", "patient_id")
    inj_snap = lambda w: (M()["Prescription"].all_objects.filter(patient=w.P1, chief_complaints="QAINJECT").count(),
                          M()["Medication"].all_objects.filter(patient=w.P1, name="QAINJECTMED").count())
    L += [C("prescriptions.list", "GET", lambda w: "/api/v1/prescriptions/", allowed=RX_READERS),
          C("doctor.prescriptions.list", "GET", lambda w: "/api/v1/doctor/prescriptions/", allowed=RX_READERS),
          C("prescriptions.retrieve", "GET", rx, allowed=RX_READERS),
          C("prescriptions.pdf", "GET", lambda w: rx(w) + "pdf/", allowed=RX_READERS, markers=None, leak=pdf_leak),
          C("prescriptions.PATCH", "PATCH", rx, lambda w: {"chief_complaints": "HACKED"}, {"D1", "STAFF"}, snap=rx_snap),
          C("prescriptions.DELETE", "DELETE", rx, None, {"D1", "STAFF"}, snap=rx_snap),
          C("prescriptions.check-interactions(P1 roster oracle)", "POST", lambda w: "/api/v1/prescriptions/check-interactions/",
            lambda w: {"generics": ["aspirin"], "patient_id": str(w.P1.id)}, P1D1R, markers=lambda w, a: ["Warfarin"]),
          C("prescriptions.create-for-P1", "POST", lambda w: "/api/v1/prescriptions/",
            lambda w: {"patient": str(w.P1.id), "clinic": str(w.C1.id), "chief_complaints": "QAINJECT", "diagnosis": "x",
                       "medications": [{"brand_name": "QAINJECTMED", "strength": "1mg", "frequency": "1+0+0"}]},
            {"D1"}, snap=inj_snap)]
    # ---- reports
    rep = lambda w: f"/api/v1/reports/{w.p1.report.id}/"
    L += [C("reports.list", "GET", lambda w: "/api/v1/reports/", allowed=P1D1R),
          C("reports.retrieve", "GET", rep, allowed=P1D1R),
          C("reports.download", "GET", lambda w: rep(w) + "download/", allowed=P1D1R, markers=None, leak=pdf_leak),
          C("reports.DELETE", "DELETE", rep, None, {"P1"},
            snap=lambda w: _f(__import__("apps.reports.models", fromlist=["x"]).MonthlyHealthReport, w.p1.report.pk))]
    # ---- appointments (P1's appointment's doctor-of-record is the UNVERIFIED doctor DU)
    ap = lambda w: f"/api/v1/appointments/{w.p1.appt.id}/"
    ap_snap = lambda w: _f(M()["Appointment"], w.p1.appt.pk, "status", "patient_id", "doctor_id")
    ps_snap = lambda w: tuple(M()["PreAppointmentSummary"].all_objects.filter(appointment_id=w.p1.appt.pk)
                              .values_list("primary_concern", flat=True))
    L += [C("appointments.list", "GET", lambda w: "/api/v1/appointments/", allowed=P1R),
          C("appointments.retrieve", "GET", ap, allowed=P1R),
          C("appointments.PATCH", "PATCH", ap, lambda w: {"status": "CANCELLED"}, P1R, snap=ap_snap),
          C("appointments.DELETE", "DELETE", ap, None, P1R, snap=ap_snap),
          C("appointments.pre-summary.GET", "GET", lambda w: ap(w) + "pre-summary/", allowed=P1R),
          C("appointments.pre-summary.POST", "POST", lambda w: ap(w) + "pre-summary/",
            lambda w: {"primary_concern": "HACKCONCERN", "reported_symptoms": "HACKSYMPTOMS"}, {"P1"}, snap=ps_snap),
          C("appointments.create-for-P1", "POST", lambda w: "/api/v1/appointments/",
            lambda w: {"patient": str(w.P1.id), "doctor": str(w.D1.id), "clinic": str(w.C1.id),
                       "scheduled_date": str(timezone.localdate())}, P1R,
            snap=lambda w: M()["Appointment"].all_objects.filter(patient=w.P1).count())]
    # ---- AI
    cv = lambda w: f"/api/v1/ai/conversations/{w.p1.conv.id}/"
    cv_snap = lambda w: (_f(M()["AIConversation"], w.p1.conv.pk, "title"),
                         M()["AIMessage"].all_objects.filter(conversation_id=w.p1.conv.pk).count())
    L += [C("ai.conversations.list", "GET", lambda w: "/api/v1/ai/conversations/", allowed={"P1"}),
          C("ai.conversations.retrieve", "GET", cv, allowed={"P1"}),
          C("ai.conversations.messages", "GET", lambda w: cv(w) + "messages/", allowed={"P1"}),
          C("ai.conversations.PATCH", "PATCH", cv, lambda w: {"title": "HACKED"}, {"P1"}, snap=cv_snap),
          C("ai.conversations.DELETE", "DELETE", cv, None, {"P1"}, snap=cv_snap),
          C("ai.ask(P1 conversation)", "POST", lambda w: "/api/v1/ai/ask/",
            lambda w: {"question": "hello there", "conversation_id": str(w.p1.conv.id), "language": "en"}, {"P1"}, snap=cv_snap)]
    # ---- sharing
    sh = lambda w: f"/api/v1/sharing/sessions/{w.p1.share.id}/"
    sh_snap = lambda w: _f(M()["ConsultationShare"], w.p1.share.pk, "is_active", "doctor_id", "expires_at")
    L += [C("sharing.sessions.list", "GET", lambda w: "/api/v1/sharing/sessions/", allowed={"P1", "D1", "D1_EXP", "D1_REV"}),
          C("sharing.sessions.retrieve", "GET", sh, allowed={"P1", "D1", "D1_EXP", "D1_REV"}),
          C("sharing.sessions.active", "GET", lambda w: "/api/v1/sharing/sessions/active/", allowed={"P1"}),
          C("sharing.revoke.POST", "POST", lambda w: f"/api/v1/sharing/{w.p1.share.id}/revoke/", None, {"P1"}, snap=sh_snap),
          C("sharing.revoke.DELETE", "DELETE", lambda w: f"/api/v1/sharing/{w.p1.share.id}/revoke/", None, {"P1"}, snap=sh_snap),
          C("sharing.scan(P1 token)", "POST", lambda w: "/api/v1/sharing/scan/", lambda w: {"token": w.p1_token}, {"D1"}, snap=sh_snap),
          C("doctor.consultation.scan-qr(P1 token)", "POST", lambda w: "/api/v1/doctor/consultation/scan-qr/",
            lambda w: {"token": w.p1_token}, {"D1"}, snap=sh_snap)]
    # ---- doctor brief + queue (qe_p1_c1 belongs to D1)
    qe_snap = lambda w: _f(M()["QueueEntry"], w.qe_p1_c1.pk, "state")
    L += [C("doctor.brief", "GET", lambda w: f"/api/v1/doctor/patients/{w.P1.id}/brief/", allowed=P1D1R - {"P1"}),
          C("doctor.queue.live", "GET", lambda w: "/api/v1/doctor/queue/live/", allowed=D1Q,
            markers=lambda w, a: qe_ids(w, "qe_p1_c1")),
          C("doctor.queue.call-next", "POST", lambda w: "/api/v1/doctor/queue/call-next/", None, D1Q,
            markers=lambda w, a: qe_ids(w, "qe_p1_c1"), snap=qe_snap)]
    for act in ("call-in", "start-consultation", "finish-consultation", "skip"):
        L.append(C(f"doctor.queue.{act}", "POST", (lambda a: lambda w: f"/api/v1/doctor/queue/{w.qe_p1_c1.id}/{a}/")(act),
                   None, D1Q, markers=lambda w, a: qe_ids(w, "qe_p1_c1"), snap=qe_snap))
    # ---- assistant desk
    tok_c2_snap = lambda w: M()["QueueEntry"].all_objects.filter(clinic=w.C2).count()
    L += [C("assistant.today", "GET", lambda w: "/api/v1/assistant/queue/today/", allowed={"STAFF"}, markers=assistant_today_markers),
          C("assistant.today?clinic_id=C1", "GET", lambda w: f"/api/v1/assistant/queue/today/?clinic_id={w.C1.id}",
            allowed={"A1", "STAFF"}, markers=lambda w, a: qe_ids(w, "qe_p1_c1", "qe_p2_c1")),
          C("assistant.today?clinic_id=C2", "GET", lambda w: f"/api/v1/assistant/queue/today/?clinic_id={w.C2.id}",
            allowed={"A2", "STAFF"}, markers=lambda w, a: qe_ids(w, "qe_p1_c2")),
          C("assistant.daily-summary?clinic_id=C1", "GET", lambda w: f"/api/v1/assistant/queue/daily-summary/?clinic_id={w.C1.id}",
            allowed={"A1", "STAFF"}, markers=None, leak=lambda w, a, s, b, ct: s == 200 and '"total_registered":2' in b),
          C("assistant.daily-summary?clinic_id=C2", "GET", lambda w: f"/api/v1/assistant/queue/daily-summary/?clinic_id={w.C2.id}",
            allowed={"A2", "STAFF"}, markers=None, leak=lambda w, a, s, b, ct: s == 200 and '"total_registered":1' in b),
          C("assistant.status(C1 entry)", "PATCH", lambda w: f"/api/v1/assistant/queue/{w.qe_p1_c1.id}/status/",
            lambda w: {"state": "NO_SHOW"}, {"A1", "STAFF"}, markers=None, snap=qe_snap),
          C("assistant.status(C2 entry)", "PATCH", lambda w: f"/api/v1/assistant/queue/{w.qe_p1_c2.id}/status/",
            lambda w: {"state": "NO_SHOW"}, {"A2", "STAFF"}, markers=None,
            snap=lambda w: _f(M()["QueueEntry"], w.qe_p1_c2.pk, "state")),
          C("assistant.assign-token(clinic_id=C2)", "POST", lambda w: "/api/v1/assistant/queue/assign-token/",
            lambda w: {"patient_phone": "+8801799000001", "patient_name": "Walkin", "doctor_id": str(w.D2.id),
                       "clinic_id": str(w.C2.id)}, {"A2", "STAFF"}, markers=None, snap=tok_c2_snap),
          C("assistant.assign-token(P1 phone lookup @own clinic)", "POST", lambda w: "/api/v1/assistant/queue/assign-token/",
            lambda w: {"patient_phone": "01711000001", "patient_name": "x", "doctor_id": str(w.D1.id),
                       "clinic_id": str(w.C1.id)}, {"A1", "STAFF"}, markers="clinical"),
          C("assistant.assign-token(P1 appointment from other clinic)", "POST", lambda w: "/api/v1/assistant/queue/assign-token/",
            lambda w: {"patient_phone": "+8801799000002", "patient_name": "Walkin", "doctor_id": str(w.D2.id),
                       "clinic_id": str(w.C2.id), "appointment_id": str(w.p1.appt.id)}, {"A1", "STAFF"}, markers=None,
            snap=lambda w: _f(M()["Appointment"], w.p1.appt.pk, "status"))]
    # ---- public display (nobody should see patient identity there)
    L += [C("queue.display(C1)", "GET", lambda w: f"/api/v1/queue/display/{w.C1.id}/", allowed=set(), markers="identity")]
    return L


CASES = cases()


@pytest.mark.django_db
@pytest.mark.parametrize("actor", ACTORS)
@pytest.mark.parametrize("case", CASES, ids=[c["id"] for c in CASES])
def test_matrix(case, actor):
    w = build_world()
    client = client_for(w, actor)
    before = case["snap"](w) if case["snap"] else None
    data = case["data"](w) if case["data"] else None
    status, body, ctype, exc = call(client, case["method"], case["url"](w), data)

    mk = case["markers"]
    if mk == "clinical":
        markers = w.P1_CLINICAL
    elif mk == "identity":
        markers = w.P1_IDENTITY + w.P1_CLINICAL
    elif callable(mk):
        markers = mk(w, actor)
    else:
        markers = []
    hits = sorted({m for m in markers if m in body})
    leaked = bool(hits) or bool(case["leak"] and case["leak"](w, actor, status, body, ctype))
    after = None
    changed = False
    if case["snap"] and exc is None:
        try:
            after = case["snap"](w)
            changed = before != after
        except Exception as e:  # broken transaction after a server error
            after = f"snap-error {e}"
    allowed = actor in case["allowed"]
    verdict = "ok"
    if not allowed and (leaked or changed):
        verdict = "VIOLATION"
    elif allowed and not (200 <= status < 300):
        verdict = "over-restricted"
    if status >= 500:
        verdict += "+500"
    RESULTS.append(dict(case=case["id"], actor=actor, status=status, verdict=verdict, leaked=hits or leaked,
                        changed=changed, before=before, after=after, exc=exc, body=body[:600]))
    assert status < 500, f"{case['id']} as {actor} -> 500: {exc}"
    assert verdict.startswith(("ok", "over-restricted")), (
        f"{case['id']} as {actor}: status={status} leaked={hits or leaked} changed={changed} "
        f"before={before} after={after} body={body[:300]}")
