import { apiClient } from './client';
import { dateLocale } from '../i18n';

/** A record the answer was grounded in (shown as a numbered source). */
export interface AICitation {
  document_id: string;
  document_title: string;
  document_date: string | null;
}

/** One retrieved chunk as returned by POST /ai/ask/ (`cited_documents`). */
interface CitedChunk {
  document_id: string | null;
  title: string;
  date: string | null;
  type: string;
  matched: boolean;
  content: string;
}

/** RECORDS = uses the person's records; GENERAL = general education, no records; DOCUMENT = explains one record. */
export type AskMode = 'RECORDS' | 'GENERAL' | 'DOCUMENT';

export interface AskAIResponse {
  conversation_id: string;
  answer: string;
  /** True when MediVault declined (e.g. a request to diagnose or prescribe). */
  is_refusal: boolean;
  citations: AICitation[];
  message_id: string;
  mode: AskMode;
}

export interface ChatMessage {
  id: string;
  sender: 'USER' | 'AI';
  content: string;
  citations?: AICitation[];
  isRefusal?: boolean;
  timestamp: string;
}

export interface Conversation {
  id: string;
  title: string;
  language: 'en' | 'bn';
  mode: AskMode;
  family_member: string | null;
  family_member_name: string | null;
  document: string | null;
  document_title: string | null;
  messages_count: number;
  last_question: string;
  created_at: string;
  updated_at: string;
}

const time = (iso?: string) =>
  (iso ? new Date(iso) : new Date()).toLocaleString(dateLocale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

export const aiApi = {
  /**
   * Ask a question. A new conversation fixes its mode, person and record; follow-ups
   * (`conversationId`) keep them whatever is sent.
   */
  ask: async (
    question: string,
    opts: { conversationId?: string; mode?: AskMode; documentId?: string; familyMemberId?: string | null; language?: 'en' | 'bn' } = {},
  ): Promise<AskAIResponse> => {
    const { data } = await apiClient.post('/ai/ask/', {
      question,
      conversation_id: opts.conversationId,
      ...(opts.conversationId
        ? {}
        : {
            mode: opts.documentId ? 'DOCUMENT' : opts.mode || 'RECORDS',
            document_id: opts.documentId || undefined,
            family_member_id: opts.familyMemberId || undefined,
          }),
      language: opts.language,
    });
    const body = data.data || data;
    const seen = new Set<string>();
    const citations: AICitation[] = ((body.cited_documents || []) as CitedChunk[])
      .filter((c) => c.document_id && !seen.has(c.document_id) && seen.add(c.document_id))
      .map((c) => ({ document_id: c.document_id as string, document_title: c.title, document_date: c.date }));
    return {
      conversation_id: body.conversation_id,
      answer: body.answer,
      is_refusal: Boolean(body.is_refusal),
      citations,
      message_id: body.message_id,
      mode: body.mode || 'RECORDS',
    };
  },

  /** GET /ai/conversations/[?family_member_id=] — this profile's past conversations, newest first. */
  listConversations: async (familyMemberId?: string | null): Promise<Conversation[]> => {
    const { data } = await apiClient.get(`/ai/conversations/${familyMemberId ? `?family_member_id=${familyMemberId}` : ''}`);
    return data.results || data.data || data;
  },

  /** GET /ai/conversations/{id}/messages/ — mapped for display. */
  getMessages: async (conversationId: string): Promise<ChatMessage[]> => {
    const { data } = await apiClient.get(`/ai/conversations/${conversationId}/messages/`);
    const rows: Array<{ id: string; sender: string; content: string; citations?: AICitation[]; created_at: string }> = data.messages || [];
    return rows.map((m) => ({
      id: m.id,
      sender: m.sender === 'USER' ? 'USER' : 'AI',
      content: m.content,
      citations: m.citations || [],
      timestamp: time(m.created_at),
    }));
  },

  deleteConversation: async (conversationId: string) => {
    await apiClient.delete(`/ai/conversations/${conversationId}/`);
  },
};

export const nowStamp = () => time();
