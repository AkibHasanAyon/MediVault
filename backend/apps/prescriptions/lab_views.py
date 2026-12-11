"""
Lab orders (T10.64, designs D07a, D11): a doctor records tests during a consultation; testing happens
outside MediVault. The patient attaches the result document — which lets that doctor open it — and
the doctor marks it reviewed. Each step notifies the other side.
"""
from django.utils import timezone
from rest_framework import permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.common.params import scope_to_profile
from apps.common.permissions import is_verified_doctor
from apps.notifications.inbox import notify
from .models import LabOrder
from apps.common.i18n import in_language_of, tr


def order_json(o, with_result=False):
    who = o.family_member.full_name if o.family_member_id else o.patient.user.full_name
    data = {
        "id": str(o.id), "status": o.status, "tests": o.test_list, "notes": o.notes,
        "ordered_at": o.created_at.isoformat(), "doctor_name": o.doctor.user.full_name,
        "clinic_name": o.clinic.name if o.clinic_id else None,
        "patient_id": str(o.patient_id), "family_member_id": str(o.family_member_id) if o.family_member_id else None,
        "person_name": who,
        "result_document_id": str(o.result_document_id) if o.result_document_id else None,
        "result_linked_at": o.result_linked_at.isoformat() if o.result_linked_at else None,
        "reviewed_at": o.reviewed_at.isoformat() if o.reviewed_at else None, "review_note": o.review_note,
    }
    d = o.result_document
    if d is not None:
        data["result"] = {
            "title": d.title or d.get_document_type_display(), "document_date": str(d.document_date),
            "uploaded_at": d.created_at.isoformat(), "user_confirmed": d.user_confirmed,
            "processing_status": d.processing_status,
        }
        if with_result:
            data["result"]["file_url"] = f"/api/v1/documents/{d.id}/file/" if d.file else None
            data["result"]["values"] = [
                {"name": e.entity_name, "value": e.entity_value, "unit": e.unit, "reference_range": e.reference_range,
                 "is_abnormal": e.is_abnormal, "type": e.entity_type, "provenance": e.provenance}
                for e in d.extracted_entities.all()
            ]
    return data


def _doctor(request):
    return request.user.doctor_profile if is_verified_doctor(request.user) else None


class DoctorLabOrdersView(APIView):
    """
    GET  /api/v1/doctor/lab-orders/?status=new|reviewed|open|all   (new = result attached, not reviewed)
    POST /api/v1/doctor/lab-orders/ {"patient": id, "tests": "Lipid profile\\nHbA1c", "notes": ""}
         — only during a consultation (active pass); the pass decides account holder vs family profile.
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        doctor = _doctor(request)
        if doctor is None:
            return Response({"error": tr("Only verified doctors have lab orders.")}, status=status.HTTP_403_FORBIDDEN)
        qs = LabOrder.objects.filter(doctor=doctor).select_related('patient__user', 'family_member', 'doctor__user', 'clinic', 'result_document')
        flt = request.query_params.get('status', 'all')
        if flt == 'new':
            qs = qs.filter(status=LabOrder.Status.RESULT_LINKED)
        elif flt == 'reviewed':
            qs = qs.filter(status=LabOrder.Status.REVIEWED)
        elif flt == 'open':
            qs = qs.filter(status=LabOrder.Status.ORDERED)
        pid = request.query_params.get('patient')
        if pid:
            qs = qs.filter(patient_id=pid)
        return Response({"success": True, "data": [order_json(o) for o in qs[:200]]})

    def post(self, request):
        from apps.patients.models import FamilyMember
        from apps.sharing.services.scope import active_share_for, ShareScope
        doctor = _doctor(request)
        if doctor is None:
            return Response({"error": tr("Only verified doctors can order tests.")}, status=status.HTTP_403_FORBIDDEN)
        share = active_share_for(doctor, request.data.get('patient'))
        if share is None:
            return Response({"code": "NO_ACTIVE_CONSULTATION", "error": tr("Tests can only be ordered during a consultation (active QR pass).")},
                            status=status.HTTP_403_FORBIDDEN)
        tests = [t.strip() for t in str(request.data.get('tests', '')).splitlines() if t.strip()]
        if not tests or len(tests) > 20 or any(len(t) > 120 for t in tests):
            return Response({"tests": [tr("List 1–20 tests, one per line.")]}, status=status.HTTP_400_BAD_REQUEST)
        fm_id = ShareScope(share).family_member_id
        assoc = doctor.clinic_associations.select_related('clinic').first()
        order = LabOrder.objects.create(
            doctor=doctor, patient=share.patient, family_member=FamilyMember.objects.filter(id=fm_id).first() if fm_id else None,
            clinic=assoc.clinic if assoc else None, tests="\n".join(tests), notes=str(request.data.get('notes', ''))[:1000],
        )
        with in_language_of(share.patient.user):
            title = (tr("{0} asked for tests for {1}", doctor.user.full_name, order.family_member.full_name)
                     if order.family_member_id else tr("{0} asked for tests", doctor.user.full_name))
            notify(share.patient.user, 'LAB_ORDER', title,
                   tr("{0}. When you have the report, upload it and attach it to this order so the doctor can review it.",
                      ', '.join(tests)),
                   '/patient/records')
        return Response({"success": True, "data": order_json(order)}, status=status.HTTP_201_CREATED)


class DoctorLabOrderDetailView(APIView):
    """GET /api/v1/doctor/lab-orders/{id}/ (with result values); POST .../review/ {"note"}; POST .../cancel/."""
    permission_classes = [permissions.IsAuthenticated]

    def _order(self, request, pk):
        doctor = _doctor(request)
        if doctor is None:
            return None
        return (LabOrder.objects.select_related('patient__user', 'family_member', 'doctor__user', 'clinic', 'result_document')
                .filter(pk=pk, doctor=doctor).first())

    def get(self, request, pk, action=None):
        o = self._order(request, pk)
        if o is None:
            return Response({"error": tr("Lab order not found.")}, status=status.HTTP_404_NOT_FOUND)
        return Response({"success": True, "data": order_json(o, with_result=True)})

    def post(self, request, pk, action=None):
        o = self._order(request, pk)
        if o is None:
            return Response({"error": tr("Lab order not found.")}, status=status.HTTP_404_NOT_FOUND)
        if action == 'review':
            if o.status != LabOrder.Status.RESULT_LINKED:
                return Response({"error": tr("Only an attached result waiting for review can be marked reviewed.")}, status=status.HTTP_409_CONFLICT)
            o.status, o.reviewed_at = LabOrder.Status.REVIEWED, timezone.now()
            o.review_note = str(request.data.get('note', ''))[:1000]
            o.save(update_fields=['status', 'reviewed_at', 'review_note'])
            with in_language_of(o.patient.user):
                notify(o.patient.user, 'LAB_REVIEWED', tr("{0} reviewed your test result", o.doctor.user.full_name),
                       (tr("Note: {0}", o.review_note) if o.review_note else tr("Discuss any questions at your next visit.")),
                       f"/patient/records/{o.result_document_id}" if o.result_document_id else '/patient/records')
        elif action == 'cancel':
            if o.status == LabOrder.Status.REVIEWED:
                return Response({"error": tr("A reviewed order cannot be cancelled.")}, status=status.HTTP_409_CONFLICT)
            o.status = LabOrder.Status.CANCELLED
            o.save(update_fields=['status'])
        else:
            return Response({"error": tr("Unknown action.")}, status=status.HTTP_400_BAD_REQUEST)
        return Response({"success": True, "data": order_json(o, with_result=True)})


class PatientLabOrdersView(APIView):
    """GET /api/v1/lab-orders/[?family_member_id=] — tests your doctors asked for (this profile)."""
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        if not hasattr(request.user, 'patient_profile'):
            return Response({"error": tr("Only patients have lab orders.")}, status=status.HTTP_403_FORBIDDEN)
        qs = scope_to_profile(LabOrder.objects.filter(patient=request.user.patient_profile)
                              .exclude(status=LabOrder.Status.CANCELLED)
                              .select_related('patient__user', 'family_member', 'doctor__user', 'clinic', 'result_document'), request)
        return Response({"success": True, "data": [order_json(o) for o in qs]})


class PatientLabOrderAttachView(APIView):
    """
    POST /api/v1/lab-orders/{id}/attach/ {"document_id"} — this record is the result; the ordering
    doctor may then open it. POST /api/v1/lab-orders/{id}/detach/ — undo, until the doctor reviews it.
    """
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, pk, action):
        from apps.documents.models import MedicalDocument
        if not hasattr(request.user, 'patient_profile'):
            return Response({"error": tr("Only patients can attach results.")}, status=status.HTTP_403_FORBIDDEN)
        o = LabOrder.objects.select_related('doctor__user', 'patient__user', 'family_member').filter(
            pk=pk, patient=request.user.patient_profile).first()
        if o is None or o.status == LabOrder.Status.CANCELLED:
            return Response({"error": tr("Lab order not found.")}, status=status.HTTP_404_NOT_FOUND)
        if o.status == LabOrder.Status.REVIEWED:
            return Response({"error": tr("Your doctor has already reviewed this result.")}, status=status.HTTP_409_CONFLICT)
        if action == 'detach':
            o.result_document, o.result_linked_at, o.status = None, None, LabOrder.Status.ORDERED
            o.save(update_fields=['result_document', 'result_linked_at', 'status'])
            return Response({"success": True, "data": order_json(o)})
        doc = MedicalDocument.objects.filter(id=request.data.get('document_id'), patient=o.patient,
                                             family_member_id=o.family_member_id).first()
        if doc is None:
            return Response({"document_id": [tr("Choose a record of the same person.")]}, status=status.HTTP_400_BAD_REQUEST)
        o.result_document, o.result_linked_at, o.status = doc, timezone.now(), LabOrder.Status.RESULT_LINKED
        o.save(update_fields=['result_document', 'result_linked_at', 'status'])
        with in_language_of(o.doctor.user):
            notify(o.doctor.user, 'LAB_RESULT',
                   tr("Result attached: {0}", o.family_member.full_name if o.family_member_id else o.patient.user.full_name),
                   tr("{0} — {1} ({2}). Waiting for your review.", ', '.join(o.test_list), doc.title or tr('a record'), doc.document_date),
                   f"/doctor/lab-results?order={o.id}")
        return Response({"success": True, "data": order_json(o)})
