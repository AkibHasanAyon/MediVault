from rest_framework import serializers
from .models import ConsultationShare, ShareAuditLog

class GenerateQRInputSerializer(serializers.Serializer):
    all_documents = serializers.BooleanField(default=True)
    vitals_90d = serializers.BooleanField(default=True)
    active_medications = serializers.BooleanField(default=True)
    specific_document_ids = serializers.ListField(
        child=serializers.UUIDField(),
        required=False,
        default=list
    )
    family_member_id = serializers.UUIDField(required=False, allow_null=True)


def _doc_titles(patient_id, ids):
    """[{id, title, date}] for documents of this patient that still exist (deleted ones drop out)."""
    from apps.documents.models import MedicalDocument
    ids = [str(x) for x in (ids or []) if x]
    if not ids:
        return []
    docs = MedicalDocument.objects.filter(patient_id=patient_id, id__in=ids)
    return [{"id": str(d.id), "title": d.title or d.get_document_type_display(),
             "date": str(d.document_date) if d.document_date else None} for d in docs]


class ShareAuditLogSerializer(serializers.ModelSerializer):
    """One access by a doctor under a share. The doctor's IP and browser stay in the audit table only."""
    doctor_name = serializers.CharField(source='doctor.user.full_name', read_only=True)
    doctor_bmdc = serializers.CharField(source='doctor.bmdc_number', read_only=True)
    accessed_documents = serializers.SerializerMethodField()

    class Meta:
        model = ShareAuditLog
        fields = [
            'id',
            'doctor_name',
            'doctor_bmdc',
            'action_summary',
            'accessed_document_ids',
            'accessed_documents',
            'created_at',
        ]

    def get_accessed_documents(self, obj):
        return _doc_titles(obj.share.patient_id, obj.accessed_document_ids)


class ConsultationShareSerializer(serializers.ModelSerializer):
    doctor_name = serializers.CharField(source='doctor.user.full_name', read_only=True, default=None)
    doctor_bmdc = serializers.CharField(source='doctor.bmdc_number', read_only=True, default=None)
    patient_name = serializers.CharField(source='patient.user.full_name', read_only=True)
    audit_logs = ShareAuditLogSerializer(many=True, read_only=True)
    status = serializers.SerializerMethodField()
    family_member_name = serializers.SerializerMethodField()
    shared_documents = serializers.SerializerMethodField()

    class Meta:
        model = ConsultationShare
        fields = [
            'id',
            'patient',
            'patient_name',
            'doctor',
            'doctor_name',
            'doctor_bmdc',
            'permitted_scope',
            'family_member_name',
            'shared_documents',
            'status',
            'is_active',
            'expires_at',
            'revoked_at',
            'audit_logs',
            'created_at',
        ]
        read_only_fields = ['id', 'patient', 'doctor', 'is_active', 'expires_at', 'created_at']

    def get_status(self, obj):
        from django.utils import timezone
        if obj.revoked_at:
            return 'REVOKED'
        if obj.is_active and obj.expires_at > timezone.now():
            return 'ACTIVE'
        return 'EXPIRED'

    def get_family_member_name(self, obj):
        fm_id = (obj.permitted_scope or {}).get('family_member_id')
        if not fm_id:
            return None
        fm = obj.patient.family_members.filter(id=fm_id).first()
        return fm.full_name if fm else None

    def get_shared_documents(self, obj):
        return _doc_titles(obj.patient_id, (obj.permitted_scope or {}).get('specific_document_ids'))


class DoctorScanQRInputSerializer(serializers.Serializer):
    token = serializers.CharField(required=True, max_length=255)

