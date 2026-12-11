from django.utils import timezone
import logging

from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import transaction
from rest_framework import viewsets, status, permissions
from rest_framework.decorators import action
from rest_framework.response import Response
from rest_framework.parsers import MultiPartParser, FormParser, JSONParser
from drf_spectacular.utils import extend_schema, OpenApiResponse, OpenApiParameter

from .models import MedicalDocument, DocumentEntity
from .serializers import (
    MedicalDocumentUploadSerializer,
    MedicalDocumentDetailSerializer,
    MedicalDocumentTimelineSerializer,
    DocumentReviewSerializer,
)
from .tasks import process_document_ocr_task, dispatch_document_processing
from .utils import merge_files_to_pdf
from apps.common.permissions import IsPatient, IsOwnerOrSharedDoctor, is_verified_doctor
from apps.common.params import uuid_param, date_param, scope_to_profile
from .validators import validate_medical_document_file
from apps.common.i18n import tr

logger = logging.getLogger('medivault.documents')
MAX_FILES_PER_UPLOAD = 20

class MedicalDocumentViewSet(viewsets.ModelViewSet):
    """
    Medical Document Management & OCR Ingestion Pipeline.
    Supports camera photo / multi-page PDF upload, asynchronous OCR & AI entity parsing,
    side-by-side verification review, and chronological timeline filtering.
    """
    permission_classes = [permissions.IsAuthenticated, IsOwnerOrSharedDoctor]
    parser_classes = [MultiPartParser, FormParser, JSONParser]

    def get_queryset(self):
        user = self.request.user
        if user.role == 'PATIENT' and hasattr(user, 'patient_profile'):
            qs = MedicalDocument.objects.filter(patient=user.patient_profile)
            # Lists show one person at a time (account holder by default); single records stay reachable.
            return scope_to_profile(qs, self.request) if self.action == 'list' else qs
        elif is_verified_doctor(user):
            # Exactly the documents covered by this doctor's active shares — scope, selected
            # family profile and specific-document choices included (PRD PR2 / QR-5).
            from apps.sharing.services.scope import documents_visible_to_doctor
            return MedicalDocument.objects.filter(documents_visible_to_doctor(user.doctor_profile))
        return MedicalDocument.objects.none()

    def get_serializer_class(self):
        if self.action == 'create':
            return MedicalDocumentUploadSerializer
        elif self.action in ['timeline', 'list']:
            return MedicalDocumentTimelineSerializer
        elif self.action == 'review':
            return DocumentReviewSerializer
        return MedicalDocumentDetailSerializer

    @extend_schema(
        summary="Upload Medical Document",
        description="Ingests single or multiple medical documents/images (JPEG, PNG, WebP, PDF, HEIC up to 10MB) and triggers background OCR and clinical entity extraction.",
        responses={202: MedicalDocumentDetailSerializer}
    )
    def create(self, request, *args, **kwargs):
        if request.user.role != 'PATIENT':
            return Response(
                {"success": False, "message": tr("Only registered patient accounts can upload medical documents.")},
                status=status.HTTP_403_FORBIDDEN
            )

        uploaded_files = request.FILES.getlist('files') or request.FILES.getlist('file')
        combine_param = str(request.data.get('combine', request.data.get('merge', 'true'))).lower() in ('true', '1', 'yes')

        # Handle multiple files upload. Every file is validated before anything is merged or
        # stored: one bad file rejects the whole request and nothing is persisted.
        if len(uploaded_files) > 1:
            if len(uploaded_files) > MAX_FILES_PER_UPLOAD:
                return Response(
                    {"success": False, "message": tr("At most {0} files can be uploaded at once.", MAX_FILES_PER_UPLOAD)},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            file_errors = {}
            for f in uploaded_files:
                try:
                    validate_medical_document_file(f)
                except DjangoValidationError as exc:
                    file_errors[f.name] = exc.messages
            if file_errors:
                return Response(
                    {"success": False, "message": tr("One or more files were rejected. Nothing was uploaded."),
                     "errors": {"files": file_errors}},
                    status=status.HTTP_400_BAD_REQUEST,
                )

            if combine_param:
                # Merge multi-page photos/images into a single unified multi-page PDF document
                import os
                first_name = os.path.splitext(uploaded_files[0].name)[0]
                try:
                    merged_file = merge_files_to_pdf(uploaded_files, base_name=f"{first_name}_combined")
                except Exception:
                    logger.exception("Failed to merge %d uploaded files", len(uploaded_files))
                    return Response(
                        {"success": False, "message": tr("These files could not be combined into one document. Try uploading them separately.")},
                        status=status.HTTP_400_BAD_REQUEST,
                    )

                data = request.data.copy()
                data.pop('files', None)
                data['file'] = merged_file
                serializer = self.get_serializer(data=data, context={'request': request})
                serializer.is_valid(raise_exception=True)
                doc = serializer.save()

                dispatch_document_processing(str(doc.id))

                return Response(
                    {
                        "success": True,
                        "message": tr("{0} images merged into a unified document for OCR & entity extraction.", len(uploaded_files)),
                        "data": {
                            "document_id": str(doc.id),
                            "status": doc.processing_status,
                            "document_type": doc.document_type,
                            "document_date": str(doc.document_date),
                            "file_url": f"/api/v1/documents/{doc.id}/file/" if doc.file else None
                        }
                    },
                    status=status.HTTP_202_ACCEPTED
                )
            else:
                # Batch upload as distinct individual documents: validate all, then save all.
                serializers_ = []
                for f in uploaded_files:
                    data = request.data.copy()
                    data.pop('files', None)
                    data['file'] = f
                    serializer = self.get_serializer(data=data, context={'request': request})
                    if not serializer.is_valid():
                        return Response(
                            {"success": False, "message": tr("One or more files were rejected. Nothing was uploaded."),
                             "errors": {f.name: serializer.errors}},
                            status=status.HTTP_400_BAD_REQUEST,
                        )
                    serializers_.append(serializer)

                with transaction.atomic():
                    docs = [ser.save() for ser in serializers_]
                created_docs = []
                for doc in docs:
                    dispatch_document_processing(str(doc.id))
                    doc.refresh_from_db()
                    created_docs.append({
                        "document_id": str(doc.id),
                        "status": doc.processing_status,
                        "document_type": doc.document_type,
                        "document_date": str(doc.document_date),
                        "file_url": f"/api/v1/documents/{doc.id}/file/" if doc.file else None
                    })

                return Response(
                    {
                        "success": True,
                        "message": tr("{0} documents accepted for background OCR and entity extraction.", len(created_docs)),
                        "data": created_docs
                    },
                    status=status.HTTP_202_ACCEPTED
                )

        # Single file upload
        serializer = self.get_serializer(data=request.data, context={'request': request})
        serializer.is_valid(raise_exception=True)
        doc = serializer.save()

        # Dispatch async background OCR task
        dispatch_document_processing(str(doc.id))

        return Response(
            {
                "success": True,
                "message": tr("Document accepted for background OCR and entity extraction."),
                "data": {
                    "document_id": str(doc.id),
                    "status": doc.processing_status,
                    "document_type": doc.document_type,
                    "document_date": str(doc.document_date),
                    "file_url": f"/api/v1/documents/{doc.id}/file/" if doc.file else None
                }
            },
            status=status.HTTP_202_ACCEPTED
        )

    def retrieve(self, request, *args, **kwargs):
        instance = self.get_object()
        if is_verified_doctor(request.user):
            # Every document a doctor opens under a share is written to the patient's audit trail (QR-7).
            from apps.sharing.services.scope import active_share_for
            from apps.sharing.services.audit_service import AuditService
            from apps.sharing.views import get_client_ip
            share = active_share_for(request.user.doctor_profile, instance.patient_id)
            if share is not None:
                AuditService.log_access(
                    share=share,
                    doctor=request.user.doctor_profile,
                    ip_address=get_client_ip(request),
                    user_agent=request.META.get('HTTP_USER_AGENT', ''),
                    action_summary="Viewed shared document",
                    accessed_document_ids=[instance.id],
                )
        serializer = self.get_serializer(instance)
        return Response(serializer.data)

    @action(detail=True, methods=['get'], url_path='file')
    def file(self, request, pk=None):
        """
        GET /api/v1/documents/{id}/file/ — the original upload, only for the owner or a doctor
        holding an active share that covers it (same scoping as retrieve). Media files are not
        served publicly; doctor downloads are written to the patient's audit trail (QR-7).
        """
        import mimetypes
        import os
        from django.http import FileResponse, Http404

        instance = self.get_object()
        if not instance.file:
            raise Http404("No file stored for this document.")
        if is_verified_doctor(request.user):
            from apps.sharing.services.scope import active_share_for
            from apps.sharing.services.audit_service import AuditService
            from apps.sharing.views import get_client_ip
            share = active_share_for(request.user.doctor_profile, instance.patient_id)
            if share is not None:
                AuditService.log_access(
                    share=share,
                    doctor=request.user.doctor_profile,
                    ip_address=get_client_ip(request),
                    user_agent=request.META.get('HTTP_USER_AGENT', ''),
                    action_summary="Opened original document file",
                    accessed_document_ids=[instance.id],
                )
        name = os.path.basename(instance.file.name)
        content_type = mimetypes.guess_type(name)[0] or 'application/octet-stream'
        response = FileResponse(instance.file.open('rb'), content_type=content_type, as_attachment=False, filename=name)
        response['Cache-Control'] = 'private, no-store'
        response['X-Content-Type-Options'] = 'nosniff'
        return response

    def perform_destroy(self, instance):
        """
        Deleting a document removes everything derived from it that is not the patient's own
        confirmed data: its search-index entries, the stored file, and medications extracted from
        it that were never confirmed. Medications the patient already confirmed stay active —
        deleting a scan must never silently stop someone's treatment.
        """
        from apps.medications.models import Medication

        doc_id = str(instance.id)
        file_field = instance.file
        file_name = file_field.name if file_field else None
        storage = file_field.storage if file_field else None

        with transaction.atomic():
            Medication.objects.filter(
                source_document=instance, review_status=Medication.ReviewStatus.PENDING_REVIEW,
            ).delete()
            instance.delete()

        # Derived copies are removed only after the database delete succeeded.
        try:
            from apps.ai_services.rag_retriever import RAGRetriever
            RAGRetriever().remove_document(doc_id)
        except Exception:
            logger.exception("Could not remove document %s from the search index", doc_id)
        if file_name and storage is not None:
            try:
                storage.delete(file_name)
            except Exception:
                logger.exception("Could not delete stored file for document %s", doc_id)

    @extend_schema(
        summary="Get Chronological Patient Timeline",
        parameters=[
            OpenApiParameter('document_type', str, description="Filter by DocType e.g. PRESCRIPTION, LAB_REPORT"),
            OpenApiParameter('family_member_id', str, description="Filter by Family Member UUID"),
            OpenApiParameter('start_date', str, description="Filter encounter dates on or after YYYY-MM-DD"),
            OpenApiParameter('end_date', str, description="Filter encounter dates on or before YYYY-MM-DD"),
        ],
        responses={200: MedicalDocumentTimelineSerializer(many=True)}
    )
    @action(detail=False, methods=['get'], url_path='timeline')
    def timeline(self, request):
        queryset = self.get_queryset()

        doc_type = request.query_params.get('document_type')
        if doc_type:
            queryset = queryset.filter(document_type=doc_type)

        if request.user.role == 'PATIENT':  # doctors already see exactly what was shared
            queryset = scope_to_profile(queryset, request)

        start_date = date_param(request, 'start_date')
        if start_date:
            queryset = queryset.filter(document_date__gte=start_date)

        end_date = date_param(request, 'end_date')
        if end_date:
            queryset = queryset.filter(document_date__lte=end_date)

        serializer = MedicalDocumentTimelineSerializer(queryset, many=True, context={'request': request})
        return Response({"success": True, "data": serializer.data})

    @extend_schema(
        summary="Review & Confirm Extracted Entities",
        description="Allows the patient to review side-by-side extraction, correct dosage/unit typos, and mark document as user confirmed.",
        request=DocumentReviewSerializer,
        responses={200: MedicalDocumentDetailSerializer}
    )
    @action(detail=True, methods=['put', 'patch'], url_path='review')
    def review(self, request, pk=None):
        doc = self.get_object()
        serializer = DocumentReviewSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        # 1. Update document metadata if provided
        update_fields = ['user_confirmed']
        if 'title' in data and data['title']:
            doc.title = data['title']
            update_fields.append('title')
        if 'document_date' in data and data['document_date']:
            if data['document_date'] != doc.document_date:
                doc.document_date_source = MedicalDocument.DateSource.PATIENT
                update_fields.append('document_date_source')
            doc.document_date = data['document_date']
            update_fields.append('document_date')
        if 'document_type' in data and data['document_type']:
            doc.document_type = data['document_type']
            update_fields.append('document_type')
        if 'issuing_doctor_name' in data:
            doc.issuing_doctor_name = data['issuing_doctor_name']
            update_fields.append('issuing_doctor_name')
        if 'issuing_clinic_name' in data:
            doc.issuing_clinic_name = data['issuing_clinic_name']
            update_fields.append('issuing_clinic_name')

        doc.user_confirmed = True
        doc.confirmed_at = timezone.now()
        update_fields.append('confirmed_at')
        doc.save(update_fields=list(set(update_fields)))

        # 2. Update entities & delete removed entities. Without an `entities` list the patient
        #    only corrected metadata: the extracted entities stay and are confirmed as they are.
        if 'entities' not in data:
            doc.extracted_entities.update(provenance=DocumentEntity.Provenance.PATIENT_CONFIRMED)
        else:
            entities_payload = data['entities']
            kept_ids = []
            with transaction.atomic():
                for item in entities_payload:
                    fields = dict(
                        entity_type=item['entity_type'],
                        entity_name=item['entity_name'],
                        entity_value=item.get('entity_value', ''),
                        unit=item.get('unit', ''),
                        reference_range=item.get('reference_range', ''),
                        is_abnormal=item.get('is_abnormal', False),
                        raw_snippet=item.get('raw_snippet', ''),
                        provenance=DocumentEntity.Provenance.PATIENT_CONFIRMED,
                    )
                    entity_id = item.get('id')
                    if entity_id and DocumentEntity.objects.filter(id=entity_id, document=doc).update(**fields):
                        kept_ids.append(entity_id)
                    else:
                        kept_ids.append(DocumentEntity.objects.create(document=doc, **fields).id)
                # Remove entities deleted by user in frontend review
                doc.extracted_entities.exclude(id__in=kept_ids).delete()

        # Auto-update RAG knowledgebase with verified data
        try:
            from apps.ai_services.rag_retriever import RAGRetriever
            RAGRetriever().index_document(doc)
        except Exception:
            pass

        # Auto-sync verified medications into active schedule
        try:
            from apps.medications.services.prescription_sync import sync_prescription_medications
            sync_prescription_medications(doc)
        except Exception:
            pass

        detail_serializer = MedicalDocumentDetailSerializer(doc, context={'request': request})
        return Response(
            {
                "success": True,
                "message": tr("Extraction and document details confirmed and updated."),
                "data": detail_serializer.data
            },
            status=status.HTTP_200_OK
        )

    @action(detail=True, methods=['post'], url_path='confirm')
    def confirm(self, request, pk=None):
        doc = self.get_object()
        doc.user_confirmed = True
        doc.confirmed_at = timezone.now()
        doc.save(update_fields=['user_confirmed', 'confirmed_at'])
        doc.extracted_entities.update(provenance=DocumentEntity.Provenance.PATIENT_CONFIRMED)

        # Auto-update RAG knowledgebase
        try:
            from apps.ai_services.rag_retriever import RAGRetriever
            RAGRetriever().index_document(doc)
        except Exception:
            pass

        # Auto-sync confirmed medications into active schedule
        try:
            from apps.medications.services.prescription_sync import sync_prescription_medications
            sync_prescription_medications(doc)
        except Exception:
            pass

        return Response({"success": True, "message": tr("Document marked as verified.")})

    @extend_schema(
        summary="Retry Document OCR & AI Pipeline",
        description="Re-triggers background OCR and clinical entity extraction for a pending or failed document.",
        responses={200: OpenApiResponse(description="Processing restarted")}
    )
    @action(detail=True, methods=['post'], url_path='retry')
    def retry(self, request, pk=None):
        doc = self.get_object()
        doc.processing_status = MedicalDocument.ProcessingStatus.PENDING
        doc.error_message = ""
        doc.save(update_fields=['processing_status', 'error_message'])
        dispatch_document_processing(str(doc.id))
        return Response({
            "success": True,
            "message": tr("Document re-queued for background processing."),
            "data": {
                "document_id": str(doc.id),
                "status": doc.processing_status,
            }
        }, status=status.HTTP_200_OK)

