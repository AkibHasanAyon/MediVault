import { apiClient } from './client';

/** A record the answer was grounded in (shown as a citation pill). */
export interface AICitation {
  document_id: string;
  document_title: string;
  document_date: string | null;
}

/** One retrieved chunk as returned by POST /ai/ask/ (`cited_documents`). */
interface CitedChunk {
  document_id: string | null; // null for the synthetic "matching lab values" block
  title: string;
  date: string | null;
  type: string;
  matched: boolean;
  content: string;
}

export interface AskAIResponse {
  conversation_id: string;
  answer: string;
  /** True when MediVault declined (e.g. no record matches the question). */
  is_refusal: boolean;
  citations: AICitation[];
  message_id: string;
}

export interface ChatMessage {
  id: string;
  sender: 'USER' | 'AI';
  content: string;
  citations?: AICitation[];
  isRefusal?: boolean;
  timestamp: string;
}

export const aiApi = {
  ask: async (question: string, conversationId?: string): Promise<AskAIResponse> => {
    const { data } = await apiClient.post('/ai/ask/', {
      question,
      conversation_id: conversationId,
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
    };
  },

  /** GET /ai/conversations/ — the patient's past conversations (newest first). */
  listConversations: async () => {
    const { data } = await apiClient.get('/ai/conversations/');
    return data.results || data.data || data;
  },

  /** GET /ai/conversations/{id}/messages/ */
  getMessages: async (conversationId: string) => {
    const { data } = await apiClient.get(`/ai/conversations/${conversationId}/messages/`);
    return data.results || data.data || data;
  },
};
