"""
Registries (T10.65, T10.67):
- Clinic assistants: today's (or a date's) appointments at their clinic, with check-in state, and
  the people who have visited their clinic. Queue information only — no health records.
- Doctors: the people they have seen or who are sharing with them now, and their own history
  with each person (visits and prescriptions they wrote). Other records still need an active pass.
Every row is one person: an account holder or one of their family profiles.
"""
import uuid

from django.db.models import Q
from django.utils import timezone
from rest_framework import permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.appointments.models import Appointment, QueueEntry
from apps.common.params import date_param, uuid_param
from apps.common.permissions import IsClinicAssistant, is_verified_doctor
from apps.patients.models import FamilyMember, PatientProfile
from apps.common.i18n import tr


def _age(dob):
    if not dob:
        return None
    today = timezone.localdate()
    return today.year - dob.year - ((today.month, today.day) < (dob.month, dob.day))


def _person(patient, fm):
    """Display fields for one person (account holder or family profile)."""
    who = fm or patient
    return {
        "patient_id": str(patient.id),
        "family_member_id": str(fm.id) if fm else None,
        "name": fm.full_name if fm else patient.user.full_name,
        "relationship": fm.get_relationship_display() if fm else None,
        "account_holder_name": patient.user.full_name if fm else None,
        "phone": patient.user.phone_number,
        "age": _age(getattr(who, 'date_of_birth', None)),
        "gender": getattr(who, 'gender', None),
    }


def _matches(person, q):
    if not q:
        return True
    q = q.lower().strip()
    digits = ''.join(ch for ch in q if ch.isdigit())
    if q in (person["name"] or '').lower() or q in (person.get("account_holder_name") or '').lower():
        return True
    return bool(digits) and len(digits) >= 4 and digits in ''.join(ch for ch in person["phone"] if ch.isdigit())


def _load_people(keys):
    """{(patient_id, fm_id): person dict} for a set of keys."""
    pids = {k[0] for k in keys}
    fids = {k[1] for k in keys if k[1]}
    patients = {p.id: p for p in PatientProfile.objects.filter(id__in=pids).select_related('user')}
    fms = {f.id: f for f in FamilyMember.objects.filter(id__in=fids)}
    return {k: _person(patients[k[0]], fms.get(k[1])) for k in keys if k[0] in patients}


# ------------------------------------------------------------------ assistant

def _assistant_clinic(request):
    from apps.appointments.views.assistant_views import resolve_scoped_clinic_id
    return resolve_scoped_clinic_id(request, request.query_params.get('clinic_id'))


class AssistantAppointmentsView(APIView):
    """
    GET /api/v1/assistant/queue/appointments/?date=YYYY-MM-DD (default today) — design A02.
    Bookings at the assistant's clinic for that day, with who it is for, the doctor, and the
    token if the person has been checked in. Check-in itself is assign-token with appointment_id.
    """
    permission_classes = [permissions.IsAuthenticated, IsClinicAssistant]

    def get(self, request):
        clinic_id, denied = _assistant_clinic(request)
        if denied:
            return denied
        day = date_param(request, 'date') or timezone.localdate()
        appts = (Appointment.objects.filter(clinic_id=clinic_id, scheduled_date=day)
                 .select_related('patient__user', 'family_member', 'doctor__user')
                 .order_by('slot_time', 'created_at'))
        tokens = {q.appointment_id: q for q in QueueEntry.objects.filter(appointment__in=appts)}
        rows = []
        for a in appts:
            q = tokens.get(a.id)
            rows.append({
                "id": str(a.id),
                "scheduled_date": str(a.scheduled_date),
                "slot_time": a.slot_time.strftime('%H:%M') if a.slot_time else None,
                "status": a.status,
                "doctor_id": str(a.doctor_id),
                "doctor_name": a.doctor.user.full_name,
                **_person(a.patient, a.family_member),
                "token": {"display": q.token_display, "state": q.state} if q else None,
            })
        return Response({"success": True, "date": str(day), "data": rows})


class AssistantPatientRegistryView(APIView):
    """
    GET /api/v1/assistant/queue/patients/?q= — people who have had a token or a booking at this
    clinic (design A03 "Patients"): name, phone, last visit, visit count, next booking. No health data.
    """
    permission_classes = [permissions.IsAuthenticated, IsClinicAssistant]

    def get(self, request):
        clinic_id, denied = _assistant_clinic(request)
        if denied:
            return denied
        today = timezone.localdate()
        stats = {}
        for pid, fid, d, st in QueueEntry.objects.filter(clinic_id=clinic_id).values_list(
                'patient_id', 'family_member_id', 'queue_date', 'state'):
            s = stats.setdefault((pid, fid), {"last_visit": None, "visits": 0, "next_appointment": None})
            if st == QueueEntry.State.DONE:
                s["visits"] += 1
            if s["last_visit"] is None or d > s["last_visit"]:
                s["last_visit"] = d
        for pid, fid, d, st in Appointment.objects.filter(clinic_id=clinic_id).values_list(
                'patient_id', 'family_member_id', 'scheduled_date', 'status'):
            s = stats.setdefault((pid, fid), {"last_visit": None, "visits": 0, "next_appointment": None})
            if d >= today and st == Appointment.Status.BOOKED:
                if s["next_appointment"] is None or d < s["next_appointment"]:
                    s["next_appointment"] = d
            elif d < today and (s["last_visit"] is None or d > s["last_visit"]):
                s["last_visit"] = d
        people = _load_people(stats.keys())
        q = request.query_params.get('q', '')
        rows = []
        for key, person in people.items():
            if not _matches(person, q):
                continue
            s = stats[key]
            rows.append({**person, "last_visit": str(s["last_visit"]) if s["last_visit"] else None, "visits": s["visits"],
                         "next_appointment": str(s["next_appointment"]) if s["next_appointment"] else None})
        rows.sort(key=lambda r: (r["last_visit"] or r["next_appointment"] or ''), reverse=True)
        return Response({"success": True, "count": len(rows), "data": rows[:200]})


# ------------------------------------------------------------------ doctor

def _doctor_relationships(doctor):
    """{(patient_id, fm_id): facts} for everyone this doctor has seen, prescribed for, or who shares now."""
    from apps.prescriptions.models import Prescription
    from apps.sharing.services.scope import active_shares_for_doctor, ShareScope
    rel = {}

    def get(k):
        return rel.setdefault(k, {"last_visit": None, "visits": 0, "prescriptions": 0, "last_prescription": None,
                                  "next_follow_up": None, "sharing_until": None})

    today = timezone.localdate()
    for pid, fid, d in QueueEntry.objects.filter(doctor=doctor, state=QueueEntry.State.DONE).values_list(
            'patient_id', 'family_member_id', 'queue_date'):
        r = get((pid, fid))
        r["visits"] += 1
        r["last_visit"] = max(filter(None, [r["last_visit"], d]))
    for pid, fid, d in Appointment.objects.filter(doctor=doctor, status=Appointment.Status.COMPLETED).values_list(
            'patient_id', 'family_member_id', 'scheduled_date'):
        r = get((pid, fid))
        r["last_visit"] = max(filter(None, [r["last_visit"], d]))
    for pid, fid, created, fu in Prescription.objects.filter(doctor=doctor).values_list(
            'patient_id', 'family_member_id', 'created_at', 'follow_up_date'):
        r = get((pid, fid))
        r["prescriptions"] += 1
        cd = timezone.localdate(created)
        r["last_prescription"] = max(filter(None, [r["last_prescription"], cd]))
        if fu and fu >= today and (r["next_follow_up"] is None or fu < r["next_follow_up"]):
            r["next_follow_up"] = fu
    for share in active_shares_for_doctor(doctor):
        fm = ShareScope(share).family_member_id
        key = (share.patient_id, uuid.UUID(str(fm)) if fm else None)
        r = get(key)
        r["sharing_until"] = max(filter(None, [r["sharing_until"], share.expires_at]))
    return rel


def _json_rel(r):
    return {
        "last_visit": str(r["last_visit"]) if r["last_visit"] else None,
        "visits": r["visits"],
        "prescriptions": r["prescriptions"],
        "last_prescription": str(r["last_prescription"]) if r["last_prescription"] else None,
        "next_follow_up": str(r["next_follow_up"]) if r["next_follow_up"] else None,
        "sharing_now": bool(r["sharing_until"]),
        "sharing_until": r["sharing_until"].isoformat() if r["sharing_until"] else None,
    }


class DoctorPatientRegistryView(APIView):
    """
    GET /api/v1/doctor/patients/?q=&filter=sharing|seen — design D02. Only people this doctor has a
    relationship with: seen in their chamber, prescribed for, or sharing with them right now.
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        if not is_verified_doctor(request.user):
            return Response({"error": tr("Only verified doctors have a patient registry.")}, status=status.HTTP_403_FORBIDDEN)
        rel = _doctor_relationships(request.user.doctor_profile)
        people = _load_people(rel.keys())
        q = request.query_params.get('q', '')
        flt = request.query_params.get('filter')
        rows = []
        for key, person in people.items():
            info = _json_rel(rel[key])
            if flt == 'sharing' and not info["sharing_now"]:
                continue
            if flt == 'seen' and not (info["visits"] or info["prescriptions"] or info["last_visit"]):
                continue
            if _matches(person, q):
                rows.append({**person, **info})
        rows.sort(key=lambda r: (r["sharing_now"], r["last_visit"] or r["last_prescription"] or ''), reverse=True)
        return Response({"success": True, "count": len(rows), "data": rows[:200]})


class DoctorPatientHistoryView(APIView):
    """
    GET /api/v1/doctor/patients/{patient_id}/history/?family_member_id= — this doctor's own history
    with one person: visits in their chamber and the prescriptions they wrote. Records the patient
    did not share stay hidden; the response says whether a pass is active now.
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, patient_id):
        from apps.prescriptions.models import Prescription
        if not is_verified_doctor(request.user):
            return Response({"error": tr("Only verified doctors can see patient history.")}, status=status.HTTP_403_FORBIDDEN)
        doctor = request.user.doctor_profile
        fm_id = uuid_param(request, 'family_member_id')
        rel = _doctor_relationships(doctor)
        key = next((k for k in rel if str(k[0]) == str(patient_id) and (str(k[1]) if k[1] else None) == (str(fm_id) if fm_id else None)), None)
        if key is None:
            return Response({"error": tr("No consultation history with this person.")}, status=status.HTTP_404_NOT_FOUND)
        person = _load_people([key])[key]
        fm_filter = {"family_member_id": fm_id} if fm_id else {"family_member__isnull": True}
        visits = [
            {"date": str(q.queue_date), "clinic": q.clinic.name, "token": q.token_display}
            for q in QueueEntry.objects.filter(doctor=doctor, patient_id=patient_id, state=QueueEntry.State.DONE, **fm_filter)
            .select_related('clinic').order_by('-queue_date')[:50]
        ]
        rxs = [
            {"id": str(r.id), "date": str(timezone.localdate(r.created_at)), "diagnosis": r.diagnosis,
             "medicines": r.medications.count(), "follow_up_date": str(r.follow_up_date) if r.follow_up_date else None,
             "clinic": r.clinic.name if r.clinic_id else None}
            for r in Prescription.objects.filter(doctor=doctor, patient_id=patient_id, **fm_filter)
            .select_related('clinic').prefetch_related('medications').order_by('-created_at')[:50]
        ]
        return Response({"success": True, "data": {**person, **_json_rel(rel[key]), "visits": visits, "prescriptions": rxs}})
