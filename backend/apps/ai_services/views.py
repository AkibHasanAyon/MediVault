import re
import unicodedata
from rest_framework.exceptions import PermissionDenied
import logging
from django.utils import timezone
from rest_framework import viewsets, permissions, status
from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework.decorators import action

from .models import AIConversation, AIMessage
from .serializers import (
    AIConversationSerializer,
    AIMessageSerializer,
    AskAIQuestionInputSerializer,
)
from .rag_retriever import RAGRetriever
from .prompts import ASK_AI_SYSTEM_PROMPT
from .openai_service import OpenAIService
from apps.common.i18n import tr

logger = logging.getLogger('medivault.ai')

class AskAIView(APIView):
    """
    Conversational Grounded RAG Assistant.
    Answers patient questions strictly referencing their uploaded clinical documents.
    Enforces zero-diagnosis and zero-dosage-change safety guardrails.
    """
    permission_classes = [permissions.IsAuthenticated]

    # Requests for diagnosis, new treatment, or dose/regimen changes (PRD PR6, §2.2 non-goals).
    # Questions about what WAS prescribed or reported ("what dose did my doctor give?") are fine.
    _MED_WORDS = r'(?:medicine|medication|meds|drug|tablet|tablets|pill|pills|capsule|insulin|dose|dosage|antibiotic|paracetamol|metformin|\w+mg)'
    UNSAFE_DIAGNOSIS_PATTERNS = [
        # English — diagnosis
        r'\b(?:diagnose|diagnosis\s+for)\s+me\b',
        r'\bwhat\s+(?:disease|illness|condition)\s+do\s+i\s+have\b',
        # English — ask to be prescribed something
        r'\bprescribe\s+(?:me|something)\b',
        # English — change / stop / skip / double a regimen
        r'\b(?:should|can|could|may|shall)\s+i\s+(?:stop|start|quit|skip|double|increase|decrease|reduce|lower|raise|change|adjust|switch|halve)\b',
        r'\b(?:change|adjust|increase|decrease|reduce|double|halve)\s+(?:my|the)\s+' + _MED_WORDS,
        r'\bhow\s+(?:many|much)\b.*\b(?:should|can|shall|must)\s+i\s+(?:take|use|inject|have)\b',
        # Bangla — diagnosis
        r'(?:রোগ\s*নির্ণয়|আমার\s*(?:কী|কি)\s*(?:হয়েছে|রোগ))',
        # Bangla — which medicine / prescribe
        r'(?:কি|কী|কোন)\s*(?:ওষুধ|ঔষধ|অ্যান্টিবায়োটিক|ট্যাবলেট).*(?:খাব|খাওয়া|উচিত|ভালো|নেব)',
        r'(?:ওষুধ|ঔষধ)\s*প্রেসক্রাইব',
        # Bangla — change / stop a dose
        r'(?:ডোজ|ডোস|মাত্রা|ইনসুলিন|ওষুধ|ঔষধ).*(?:বাড়া|কমা|বন্ধ|পরিবর্তন|দ্বিগুণ|ছেড়ে)',
        r'(?:কয়টা|কতগুলো|কতটুকু|কতটা).*(?:খাব|খাওয়া|নেব)',
    ]
    _COMPILED_UNSAFE = None

    @classmethod
    def _unsafe_patterns(cls):
        # NFC-normalise patterns and input alike: Bangla letters such as য় (U+09DF) have
        # decomposed canonical forms, so un-normalised text silently fails to match.
        if cls._COMPILED_UNSAFE is None:
            cls._COMPILED_UNSAFE = [
                re.compile(unicodedata.normalize('NFC', p), re.IGNORECASE) for p in cls.UNSAFE_DIAGNOSIS_PATTERNS
            ]
        return cls._COMPILED_UNSAFE

    # "Which medicine should I take?" is a treatment request — unless the patient is asking what
    # their own prescription/records say ("...according to my prescription?"), which is grounded.
    CHOOSE_TREATMENT_PATTERNS = [
        re.compile(r'\b(?:what|which)\s+' + _MED_WORDS + r'\b.*\b(?:should|shall|can|must)\s+i\b', re.IGNORECASE),
        re.compile(r'\b(?:what|which)\s+(?:medicine|drug|antibiotic|tablet|pill)\b.*\b(?:best|good|take|use|buy)\b', re.IGNORECASE),
    ]
    GROUNDED_REFERENCE = re.compile(r'\b(?:prescri\w*|my\s+doctor|according\s+to|my\s+(?:records?|reports?))\b', re.IGNORECASE)

    def is_unsafe_medical_request(self, text: str) -> bool:
        normalized = unicodedata.normalize('NFC', text).lower()
        if any(p.search(normalized) for p in self._unsafe_patterns()):
            return True
        if not self.GROUNDED_REFERENCE.search(normalized):
            return any(p.search(normalized) for p in self.CHOOSE_TREATMENT_PATTERNS)
        return False

    def post(self, request):
        user = request.user
        if not hasattr(user, 'patient_profile'):
            return Response({"error": tr("Only registered patients can use Ask AI.")}, status=status.HTTP_403_FORBIDDEN)

        serializer = AskAIQuestionInputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        question = data['question'].strip()
        conv_id = data.get('conversation_id')

        # Dynamically detect user's language from question to always match user's language
        has_bengali_script = bool(re.search(r'[\u0980-\u09ff]', question))
        request_lang = request.data.get('language')

        if has_bengali_script:
            lang = 'bn'
        elif request_lang in ['en', 'bn']:
            lang = request_lang
        else:
            banglish_words = {
                'amar', 'amr', 'kemon', 'achen', 'apni', 'tumi', 'osudh', 'khabo', 'korbo',
                'ki', 'kintu', 'bhalo', 'valo', 'kore', 'hoy', 'hoyeche', 'lagbe', 'bolun',
                'koto', 'keno', 'ekhon', 'shomossha', 'matha', 'betha', 'pani', 'khawa'
            }
            tokens = set(re.findall(r'[a-zA-Z]+', question.lower()))
            if len(tokens & banglish_words) >= 2 or any(w in tokens for w in ['kemon', 'achen', 'amr', 'osudh', 'khabo']):
                lang = 'banglish'
            else:
                lang = 'en'

        patient = user.patient_profile

        # Get or create conversation thread. Mode, person and record are fixed at the start.
        if conv_id:
            try:
                conversation = AIConversation.objects.select_related('family_member', 'document').get(id=conv_id, patient=patient)
            except AIConversation.DoesNotExist:
                return Response({"error": tr("Conversation not found or access denied.")}, status=status.HTTP_404_NOT_FOUND)
        else:
            from apps.documents.models import MedicalDocument
            from apps.patients.models import FamilyMember
            family_member, document = None, None
            if data.get('document_id'):
                document = MedicalDocument.objects.filter(id=data['document_id'], patient=patient).select_related('family_member').first()
                if document is None:
                    return Response({"error": tr("Record not found.")}, status=status.HTTP_404_NOT_FOUND)
                family_member = document.family_member
                mode = AIConversation.Mode.DOCUMENT
            else:
                mode = data.get('mode') or AIConversation.Mode.RECORDS
                if mode == AIConversation.Mode.DOCUMENT:
                    return Response({"document_id": [tr("Choose the record to explain.")]}, status=status.HTTP_400_BAD_REQUEST)
                if data.get('family_member_id') and mode == AIConversation.Mode.RECORDS:
                    family_member = FamilyMember.objects.filter(id=data['family_member_id'], primary_account=patient).first()
                    if family_member is None:
                        return Response({"error": tr("Family profile not found.")}, status=status.HTTP_404_NOT_FOUND)
            first_words = " ".join(question.split()[:5])
            title = f"{first_words}..." if len(first_words) < len(question) else question
            if document is not None:
                title = f"Explain: {document.title or document.get_document_type_display()}"
            conversation = AIConversation.objects.create(
                patient=patient,
                title=title[:255],
                language='bn' if lang in ['bn', 'banglish'] else 'en',
                mode=mode, family_member=family_member, document=document,
            )

        # 1. Check for unsafe medical prescription / diagnosis request
        if self.is_unsafe_medical_request(question):
            logger.info("Medical safety refusal triggered for user question: %s", question)
            is_english = (lang == 'en')
            refusal_text = (
                "I am your MediVault health companion and personal assistant, not a doctor. 😊\n\n"
                "For your safety, I cannot diagnose medical conditions, recommend specific unprescribed medications, or change dosages. "
                "Please consult a registered physician for clinical diagnosis and safe prescriptions.\n\n"
                "However, I would love to help you understand your test reports, active medications, or discuss healthy lifestyle tips!"
                if is_english else
                "আমি আপনার মেডিভল্ট স্বাস্থ্য সহকারী ও বন্ধু, কিন্তু কোনো লাইসেন্সপ্রাপ্ত ডাক্তার নই। 😊\n\n"
                "আপনার নিরাপত্তার জন্য আমি কোনো রোগ নির্ণয় বা নতুন ওষুধ প্রেসক্রাইব/সুপারিশ করতে পারি না। "
                "আপনার এই লক্ষণের সঠিক চিকিৎসার জন্য অনুগ্রহ করে একজন নিবন্ধিত ডাক্তারের সাথে যোগাযোগ করুন।\n\n"
                "তবে আপনার যেকোনো টেস্ট রিপোর্ট বুঝতে, স্বাস্থ্যকর ডায়েট বা লাইফস্টাইল টিপসের বিষয়ে জানতে চাইলে আমি সবসময় আপনার পাশে আছি!"
            )

            # Record in conversation history
            AIMessage.objects.create(conversation=conversation, sender=AIMessage.Sender.USER, content=question)
            ai_msg = AIMessage.objects.create(conversation=conversation, sender=AIMessage.Sender.ASSISTANT, content=refusal_text)

            return Response({
                "success": True,
                "conversation_id": str(conversation.id),
                "answer": refusal_text,
                "is_refusal": True,
                "cited_documents": [],
                "message_id": str(ai_msg.id)
            }, status=status.HTTP_200_OK)

        # 2-3. Context for this conversation's mode, for this person only (T10.35).
        from .context import build_profile_context, build_document_context, profile_documents
        mode = conversation.mode
        matched_chunks, cited_ids = [], []
        if mode == AIConversation.Mode.GENERAL:
            patient_profile_str = "General education mode: no personal records are attached."
            context_str = "None. Do not refer to or guess anything about the person's own health records."
            mode_directive = ("Answer as general health education only. Say clearly that the answer is not personalised "
                              "and does not interpret the person's records.")
        elif mode == AIConversation.Mode.DOCUMENT and conversation.document_id:
            doc = conversation.document
            patient_profile_str = f"Person: {conversation.family_member.full_name if conversation.family_member else user.full_name}"
            context_str = build_document_context(doc)
            cited_ids = [str(doc.id)]
            matched_chunks = [{"document_id": str(doc.id), "title": doc.title or doc.get_document_type_display(),
                               "date": str(doc.document_date), "type": doc.document_type, "matched": True,
                               "content": context_str[:600]}]
            mode_directive = ("Explain ONLY this record in simple words. Restate values exactly as written; where the source gives "
                              "no reference range, say so and do not label the value normal or abnormal. Do not diagnose or "
                              "suggest treatment changes. End by suggesting what the person could ask their doctor.")
        else:
            patient_profile_str = build_profile_context(patient, conversation.family_member)
            retriever = RAGRetriever()
            allowed = {str(i) for i in profile_documents(patient, conversation.family_member).values_list('id', flat=True)}
            chunks = [c for c in retriever.retrieve_context(patient_id=str(patient.id), query_text=question, top_k=6)
                      if c.get('document_id') and str(c['document_id']) in allowed][:4]
            # Only records that actually match the question are cited (PRD AI-1).
            matched_chunks = [c for c in chunks if c.get('matched', True)]
            context_blocks = []
            for c in matched_chunks:
                cited_ids.append(c["document_id"])
                context_blocks.append(f"Document [{c['title']} | Date: {c.get('date')}]:\n{c['content']}")
            context_str = "\n\n---\n\n".join(context_blocks) if context_blocks else "No specific document excerpts found."
            background = [c for c in chunks if not c.get('matched', True)]
            if background:
                context_str += (
                    "\n\n=== RECENT RECORDS (NOT MATCHED TO THE QUESTION; never cite them as the answer) ===\n"
                    + "\n\n---\n\n".join(f"Document [{c['title']} | Date: {c.get('date')}]:\n{c['content']}" for c in background)
                )
            mode_directive = "Use only this person's records above; if they do not answer the question, say so."

        # 4. Build multi-turn context (last 6 messages)
        recent_messages = conversation.messages.order_by('-created_at')[:6]
        history = []
        for m in reversed(list(recent_messages)):
            role = "user" if m.sender == AIMessage.Sender.USER else "assistant"
            history.append({"role": role, "content": m.content})

        # Dynamic language directive based on user input
        if lang == 'en':
            lang_directive = "The patient asked in English. You MUST reply in fluent, warm, supportive English. Do NOT reply in Bangla."
        elif lang == 'bn':
            lang_directive = "The patient asked in Bangla (বাংলা). You MUST reply in warm, empathetic, fluent Bangla."
        else:
            lang_directive = "The patient asked in Banglish (Bengali in English letters). Reply warmly in fluent Bangla (or conversational Banglish with simple English medical terms)."

        # Append current user prompt with injected Patient Context & RAG
        prompt_with_context = (
            f"=== PATIENT PROFILE & HEALTH CONTEXT ===\n"
            f"{patient_profile_str}\n\n"
            f"=== RELEVANT UPLOADED DOCUMENT EXCERPTS ===\n"
            f"{context_str}\n\n"
            f"=== PATIENT'S QUESTION / MESSAGE ===\n"
            f"{question}\n\n"
            f"(Instruction: Be a warm, conversational personal health assistant and friend. "
            f"{lang_directive} "
            f"{mode_directive} "
            f"Use clean markdown formatting with clear headings, bullet points, and bold text for readability. "
            f"Do not prescribe new prescription medications.)"
        )
        history.append({"role": "user", "content": prompt_with_context})

        # 5. Generate friendly, grounded response using OpenAI GPT-4o-mini
        ai_service = OpenAIService()
        answer = ""
        if ai_service.is_api_configured():
            try:
                from openai import OpenAI
                client = OpenAI(api_key=ai_service.api_key)
                completion = client.chat.completions.create(
                    model=ai_service.model,
                    temperature=0.7,  # Friendly, natural, empathetic tone
                    messages=[
                        {"role": "system", "content": ASK_AI_SYSTEM_PROMPT},
                        *history
                    ]
                )
                answer = completion.choices[0].message.content.strip()
            except Exception as e:
                logger.error("OpenAI API call failed in AskAIView: %s", str(e))

        if not answer and mode == AIConversation.Mode.DOCUMENT and conversation.document_id:
            from .context import offline_document_answer
            answer = offline_document_answer(conversation.document, english=(lang == 'en'))
        if not answer and mode == AIConversation.Mode.GENERAL:
            answer = (
                "General health questions need the AI service, which is not available right now. Please try again later, "
                "or ask your doctor."
                if lang == 'en' else
                "সাধারণ স্বাস্থ্য প্রশ্নের উত্তর দিতে AI পরিষেবা লাগে, যা এই মুহূর্তে পাওয়া যাচ্ছে না। পরে আবার চেষ্টা করুন অথবা আপনার ডাক্তারকে জিজ্ঞাসা করুন।"
            )

        if not answer:
            # Fallback friendly response when offline
            q_lower = question.lower()
            is_english = (lang == 'en')
            if any(k in q_lower for k in ['hello', 'hi', 'hey', 'কেমন', 'হ্যালো', 'সালাম']):
                answer = (
                    f"Hello {user.full_name}! 😊 I am your MediVault personal health assistant and friend.\n\n"
                    "How are you feeling today? Whether you want to discuss healthy lifestyle habits, explore nutrition tips, or understand your diagnostic lab reports, I'm right here with you!"
                    if is_english else
                    f"হ্যালো {user.full_name}! 😊 আমি আপনার মেডিভল্ট ব্যক্তিগত স্বাস্থ্য সহকারী ও বন্ধু।\n\n"
                    "আপনার স্বাস্থ্য, লাইফস্টাইল বা টেস্ট রিপোর্ট সম্পর্কিত যেকোনো বিষয়ে আমাকে নির্দ্বিধায় জিজ্ঞাসা করতে পারেন। আজ আপনাকে কীভাবে সাহায্য করতে পারি?"
                )
            elif matched_chunks:
                answer = (
                    f"Based on your uploaded medical records:\n\n{matched_chunks[0]['content'][:250]}...\n\n"
                    "Please let me know if you would like me to explain any specific test results or values in detail! 😊"
                    if is_english else
                    f"আপনার আপলোডকৃত রেকর্ড অনুযায়ী:\n\n{matched_chunks[0]['content'][:250]}...\n\n"
                    "আপনার স্বাস্থ্য বা রিপোর্ট সম্পর্কে আর কোনো বিষয় জানতে চাইলে আমাকে বলতে পারেন! 😊"
                )
            else:
                answer = (
                    f"Thank you for reaching out {user.full_name}! 😊 While there isn't a specific record uploaded for this topic in your vault yet, I'm here as your personal health assistant to share wellness tips, explain medical concepts, and support your daily health journey."
                    if is_english else
                    f"ধন্যবাদ আপনার বার্তার জন্য {user.full_name}! 😊 আপনার রেকর্ডে এই বিষয়ে সরাসরি কোনো নথি আপলোড করা নেই, তবে সাধারণ স্বাস্থ্যকর জীবনযাত্রা ও সচেতনতার জন্য আমি আপনার পাশে আছি। কোনো নির্দিষ্ট শারীরিক অসুস্থতা বা চিকিৎসার প্রয়োজনে আপনার ডাক্তারের পরামর্শ নিন।"
                )

        # 6. Persist user and assistant messages
        AIMessage.objects.create(conversation=conversation, sender=AIMessage.Sender.USER, content=question)
        ai_msg = AIMessage.objects.create(
            conversation=conversation,
            sender=AIMessage.Sender.ASSISTANT,
            content=answer,
            cited_document_ids=list(set(cited_ids))
        )
        conversation.save(update_fields=['updated_at'])

        return Response({
            "success": True,
            "conversation_id": str(conversation.id),
            "answer": answer,
            "is_refusal": False,
            "cited_documents": matched_chunks,
            "message_id": str(ai_msg.id),
            "mode": conversation.mode,
        }, status=status.HTTP_200_OK)


class AIConversationViewSet(viewsets.ModelViewSet):
    """
    Manages chat history and message threads between patient and MediVault AI.
    """
    permission_classes = [permissions.IsAuthenticated]
    serializer_class = AIConversationSerializer

    def get_queryset(self):
        user = self.request.user
        if not hasattr(user, 'patient_profile'):
            return AIConversation.objects.none()
        qs = AIConversation.objects.filter(patient=user.patient_profile).select_related('family_member', 'document')
        if self.action == 'list':
            # History follows the profile being viewed; general questions belong to the account holder.
            from apps.common.params import scope_to_profile
            qs = scope_to_profile(qs, self.request)
        return qs

    def perform_create(self, serializer):
        if not hasattr(self.request.user, 'patient_profile'):
            raise PermissionDenied(tr("Only patients can start Ask AI conversations."))
        serializer.save(patient=self.request.user.patient_profile)

    @action(detail=True, methods=['get'])
    def messages(self, request, pk=None):
        conv = self.get_object()
        msgs = conv.messages.all().order_by('created_at')
        return Response({
            "success": True,
            "conversation_id": str(conv.id),
            "title": conv.title,
            "messages": AIMessageSerializer(msgs, many=True).data
        }, status=status.HTTP_200_OK)

