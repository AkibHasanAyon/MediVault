from rest_framework import serializers
from .models import AIConversation, AIMessage

class AIMessageSerializer(serializers.ModelSerializer):
    citations = serializers.SerializerMethodField()

    class Meta:
        model = AIMessage
        fields = [
            'id',
            'conversation',
            'sender',
            'content',
            'cited_document_ids',
            'citations',
            'created_at',
        ]
        read_only_fields = ['id', 'created_at']

    def get_citations(self, obj):
        """Cited records that still exist on this account: id, title, date."""
        from apps.documents.models import MedicalDocument
        ids = [i for i in (obj.cited_document_ids or []) if i]
        if not ids:
            return []
        docs = MedicalDocument.objects.filter(id__in=ids, patient_id=obj.conversation.patient_id)
        return [{"document_id": str(d.id), "document_title": d.title or d.get_document_type_display(),
                 "document_date": str(d.document_date) if d.document_date else None} for d in docs]


class AIConversationSerializer(serializers.ModelSerializer):
    """List/detail of a conversation (messages come from /conversations/{id}/messages/)."""
    messages_count = serializers.IntegerField(source='messages.count', read_only=True)
    family_member_name = serializers.CharField(source='family_member.full_name', read_only=True, default=None)
    document_title = serializers.SerializerMethodField()
    last_question = serializers.SerializerMethodField()

    class Meta:
        model = AIConversation
        fields = [
            'id',
            'patient',
            'title',
            'language',
            'mode',
            'family_member',
            'family_member_name',
            'document',
            'document_title',
            'messages_count',
            'last_question',
            'created_at',
            'updated_at',
        ]
        read_only_fields = ['id', 'patient', 'mode', 'family_member', 'document', 'created_at', 'updated_at']

    def get_document_title(self, obj):
        d = obj.document
        return (d.title or d.get_document_type_display()) if d else None

    def get_last_question(self, obj):
        m = obj.messages.filter(sender=AIMessage.Sender.USER).order_by('-created_at').first()
        return m.content[:140] if m else ""


class AskAIQuestionInputSerializer(serializers.Serializer):
    conversation_id = serializers.UUIDField(required=False, allow_null=True)
    question = serializers.CharField(max_length=2000, required=True)
    language = serializers.ChoiceField(choices=[('bn', 'Bangla'), ('en', 'English')], default='bn')
    # New conversations only; a continued conversation keeps what it started with.
    mode = serializers.ChoiceField(choices=['RECORDS', 'GENERAL', 'DOCUMENT'], required=False)
    document_id = serializers.UUIDField(required=False, allow_null=True)
    family_member_id = serializers.UUIDField(required=False, allow_null=True)

