import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Bot, Send, Plus, Search, Trash2, FileText, BookOpen, UserRound, ShieldCheck, MessageSquare } from 'lucide-react';
import { aiApi, AskMode, ChatMessage, Conversation, nowStamp } from '../../api/ai';
import { documentsApi, MedicalDocument } from '../../api/documents';
import { MarkdownRenderer } from '../../components/common/MarkdownRenderer';
import { ConfirmDialog } from '../../components/common/ConfirmDialog';
import { useActiveProfile } from '../../context/ActiveProfileContext';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import { useToast } from '../../context/ToastContext';
import { getApiErrorMessage } from '../../utils/apiError';
import { t, msg, dateLocale } from '../../i18n';

const SUGGESTIONS: Record<AskMode, Array<{ en: string; bn: string }>> = {
  RECORDS: [
    { en: 'What medicines am I taking, and when?', bn: 'আমি কোন ওষুধ কখন খাচ্ছি?' },
    { en: 'How have my recent blood sugar readings been?', bn: 'আমার সাম্প্রতিক সুগারের রিডিং কেমন?' },
    { en: 'What should I ask my doctor at my next visit?', bn: 'পরের ভিজিটে ডাক্তারকে কী জিজ্ঞাসা করব?' },
  ],
  DOCUMENT: [
    { en: 'Can you explain these results in simple words?', bn: 'এই রিপোর্টের ফলাফল সহজ ভাষায় বুঝিয়ে বলুন।' },
    { en: 'What should I ask my doctor about this report?', bn: 'এই রিপোর্ট নিয়ে ডাক্তারকে কী জিজ্ঞাসা করব?' },
  ],
  GENERAL: [
    { en: 'What is cholesterol?', bn: 'কোলেস্টেরল কী?' },
    { en: 'What are healthy eating habits for blood sugar?', bn: 'সুগার নিয়ন্ত্রণে কেমন খাবার ভালো?' },
  ],
};

const MODE_LABEL: Record<AskMode, string> = {
  RECORDS: msg('Uses your records'),
  DOCUMENT: msg('Explains one record'),
  GENERAL: msg('General education · no records'),
};

/** Ask AI (Designs P26–P27): history, record vs general mode, "Explain this record", numbered sources. */
export const PatientAskPage: React.FC = () => {
  const { user } = useAuth();
  const { activeId, activeMember } = useActiveProfile();
  const { language } = useLanguage();
  const { showToast } = useToast();
  const [params, setParams] = useSearchParams();
  const person = activeMember?.full_name || user?.full_name || 'you';

  const [conversations, setConversations] = useState<Conversation[] | null>(null);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState<Conversation | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loadingThread, setLoadingThread] = useState(false);
  const [mode, setMode] = useState<AskMode>('RECORDS');
  const [records, setRecords] = useState<MedicalDocument[] | null>(null);
  const [recordId, setRecordId] = useState('');
  const [lang, setLang] = useState<'en' | 'bn'>(language === 'bn' ? 'bn' : 'en');
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [deleting, setDeleting] = useState<Conversation | null>(null);
  // Phones: history collapses so the conversation comes first; desktop always shows it.
  const [showHistory, setShowHistory] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const autoAsked = useRef(false);

  const loadConversations = useCallback(async () => {
    try {
      setConversations(await aiApi.listConversations(activeId));
    } catch {
      setConversations([]);
    }
  }, [activeId]);

  useEffect(() => {
    loadConversations();
    documentsApi
      .getTimeline()
      .then((docs) => setRecords(docs.filter((d) => d.processing_status === 'COMPLETED')))
      .catch(() => setRecords([]));
  }, [loadConversations]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, sending]);

  const openConversation = useCallback(async (c: Conversation) => {
    setActive(c);
    setLoadingThread(true);
    setParams((p) => {
      const n = new URLSearchParams(p);
      n.set('c', c.id);
      n.delete('document');
      return n;
    });
    try {
      setMessages(await aiApi.getMessages(c.id));
    } catch (err) {
      showToast(getApiErrorMessage(err, t('This conversation could not be opened.')), 'error');
    } finally {
      setLoadingThread(false);
    }
  }, [setParams, showToast]);

  const startNew = (m: AskMode = 'RECORDS', docId = '') => {
    setActive(null);
    setMessages([]);
    setMode(m);
    setRecordId(docId);
    setInput('');
    setParams({});
  };

  const send = async (text: string, override?: { mode: AskMode; documentId?: string }) => {
    const q = text.trim();
    if (!q || sending) return;
    const useMode = override?.mode || mode;
    const docId = override?.documentId ?? recordId;
    if (!active && useMode === 'DOCUMENT' && !docId) {
      showToast(t('Choose the record you want explained.'), 'error');
      return;
    }
    setMessages((prev) => [...prev, { id: `u${Date.now()}`, sender: 'USER', content: q, timestamp: nowStamp() }]);
    setInput('');
    setSending(true);
    try {
      const res = await aiApi.ask(q, {
        conversationId: active?.id,
        mode: useMode,
        documentId: useMode === 'DOCUMENT' ? docId : undefined,
        familyMemberId: useMode === 'RECORDS' ? activeId : null,
        language: lang,
      });
      setMessages((prev) => [
        ...prev,
        { id: res.message_id, sender: 'AI', content: res.answer, citations: res.citations, isRefusal: res.is_refusal, timestamp: nowStamp() },
      ]);
      if (!active) {
        const list = await aiApi.listConversations(activeId).catch(() => null);
        if (list) {
          setConversations(list);
          const created = list.find((c) => c.id === res.conversation_id);
          if (created) {
            setActive(created);
            setParams({ c: created.id });
          }
        }
      } else {
        loadConversations();
      }
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        { id: `e${Date.now()}`, sender: 'AI', content: getApiErrorMessage(err, t('Sorry, there was a connection problem. Please try again.')), isRefusal: true, timestamp: nowStamp() },
      ]);
    } finally {
      setSending(false);
    }
  };

  // Deep links: ?c=<conversation> reopens it; ?document=<record> starts "Explain this record".
  useEffect(() => {
    if (conversations === null) return;
    const cid = params.get('c');
    const doc = params.get('document');
    if (cid && active?.id !== cid) {
      const c = conversations.find((x) => x.id === cid);
      if (c) openConversation(c);
    } else if (doc && !autoAsked.current) {
      autoAsked.current = true;
      setActive(null);
      setMessages([]);
      setMode('DOCUMENT');
      setRecordId(doc);
      send(lang === 'bn' ? SUGGESTIONS.DOCUMENT[0].bn : SUGGESTIONS.DOCUMENT[0].en, { mode: 'DOCUMENT', documentId: doc });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversations, params]);

  const removeConversation = async () => {
    if (!deleting) return;
    try {
      await aiApi.deleteConversation(deleting.id);
      if (active?.id === deleting.id) startNew();
      setDeleting(null);
      loadConversations();
      showToast(t('Conversation deleted.'));
    } catch (err) {
      showToast(getApiErrorMessage(err, t('Could not delete this conversation.')), 'error');
    }
  };

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (conversations || []).filter((c) => !q || `${c.title} ${c.last_question} ${c.document_title || ''}`.toLowerCase().includes(q));
  }, [conversations, query]);

  const currentMode: AskMode = active?.mode || mode;
  const currentRecord = active?.document_title || records?.find((r) => r.id === recordId)?.title || null;
  const citedOrder = useMemo(() => {
    // Number sources across the conversation in order of first appearance: [1], [2], …
    const order: string[] = [];
    messages.forEach((m) => (m.citations || []).forEach((c) => !order.includes(c.document_id) && order.push(c.document_id)));
    return order;
  }, [messages]);

  return (
    <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 grid grid-cols-1 lg:grid-cols-[300px_1fr] gap-4 items-start">
      {/* History */}
      <aside className="bg-white rounded-card border border-slate-200 p-3 space-y-3 lg:sticky lg:top-36" aria-label={t('Conversation history')}>
        <button
          type="button"
          onClick={() => startNew()}
          className="w-full inline-flex items-center justify-center gap-2 min-h-touch rounded-xl bg-medivault-primary text-white text-label hover:bg-medivault-primaryDark"
        >
          <Plus className="w-4 h-4" /> {t('New conversation')}
        </button>
        <button
          type="button"
          onClick={() => setShowHistory((v) => !v)}
          aria-expanded={showHistory}
          className="lg:hidden w-full min-h-touch rounded-xl border border-slate-300 text-label text-slate-700"
        >
          {showHistory ? t('Hide history') : t('History ({0})', conversations?.length ?? 0)}
        </button>
        <div className={`${showHistory ? 'block' : 'hidden'} lg:block space-y-3`}>
        <label className="relative block">
          <span className="sr-only">{t('Search conversations')}</span>
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('Search questions or records')}
            className="w-full pl-9 pr-3 min-h-touch border border-slate-300 rounded-xl text-secondary"
          />
        </label>
        <ul className="space-y-1 max-h-[50vh] lg:max-h-[65vh] overflow-y-auto">
          {conversations === null ? (
            <li className="text-caption text-slate-500 px-2 py-3">{t('Loading…')}</li>
          ) : shown.length === 0 ? (
            <li className="text-caption text-slate-500 px-2 py-3">{conversations.length ? t('No conversations match.') : t('No conversations yet.')}</li>
          ) : (
            shown.map((c) => (
              <li key={c.id} className="group flex items-start gap-1">
                <button
                  type="button"
                  onClick={() => {
                    setShowHistory(false);
                    openConversation(c);
                  }}
                  aria-current={active?.id === c.id ? 'true' : undefined}
                  className={`flex-1 min-w-0 text-left px-3 py-2 rounded-xl ${active?.id === c.id ? 'bg-teal-50' : 'hover:bg-slate-50'}`}
                >
                  <span className="block text-secondary font-semibold text-slate-900 truncate">{c.title}</span>
                  <span className="block text-caption text-slate-500 truncate">
                    {c.mode === 'GENERAL' ? t('General education') : c.mode === 'DOCUMENT' ? c.document_title || t('A record') : c.family_member_name ? t("{0}'s records", c.family_member_name) : t('Your records')} ·{' '}
                    {new Date(c.updated_at).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short' })}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setDeleting(c)}
                  className="p-2 rounded-lg text-slate-400 hover:text-rose-700 hover:bg-rose-50"
                  aria-label={t('Delete conversation {0}', c.title)}
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </li>
            ))
          )}
        </ul>
        {activeMember && <p className="text-caption text-slate-500 px-1">{t('Showing conversations about {0}.', activeMember.full_name)}</p>}
        </div>
      </aside>

      {/* Conversation */}
      <section className="bg-white rounded-card border border-slate-200 flex flex-col min-h-[560px]" aria-label={t('Ask AI')}>
        <header className="px-4 sm:px-5 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Bot className="w-6 h-6 text-medivault-primary shrink-0" />
            <div className="min-w-0">
              <h1 className="text-card-title text-slate-900 truncate">{active ? active.title : t('Ask AI')}</h1>
              <p className="text-caption text-slate-500">{t(MODE_LABEL[currentMode])}</p>
            </div>
          </div>
          <div role="radiogroup" aria-label={t('Answer language')} className="flex gap-1 text-label">
            {(['en', 'bn'] as const).map((l) => (
              <button
                key={l}
                role="radio"
                aria-checked={lang === l}
                onClick={() => setLang(l)}
                className={`px-3 min-h-[36px] rounded-full border ${lang === l ? 'bg-medivault-primary text-white border-medivault-primary' : 'border-slate-300 text-slate-700'}`}
              >
                {l === 'en' ? t('English') : 'বাংলা'}
              </button>
            ))}
          </div>
        </header>

        {/* What this conversation can see */}
        {currentMode === 'GENERAL' && (
          <p className="mx-4 sm:mx-5 mt-3 p-3 rounded-xl border border-slate-200 bg-slate-50 text-secondary text-slate-700">
            <strong>{t('General education.')}</strong> {t('No health records are attached. Answers are not personalised and do not interpret {0}\'s health.', person)}
          </p>
        )}
        {currentMode === 'DOCUMENT' && currentRecord && (
          <p className="mx-4 sm:mx-5 mt-3 p-3 rounded-xl border border-teal-200 bg-teal-50/60 text-secondary text-slate-800 flex items-start gap-2">
            <FileText className="w-4 h-4 mt-0.5 text-medivault-primary shrink-0" />
            <span>
              {t('Explaining')} <strong>{currentRecord}</strong> {t('only.')}{' '}
              {(active?.document || recordId) && (
                <Link to={`/patient/records/${active?.document || recordId}`} className="text-medivault-primaryDark underline">
                  {t('Open the record')}
                </Link>
              )}
            </span>
          </p>
        )}
        {currentMode === 'RECORDS' && (active || messages.length > 0) && (
          <p className="mx-4 sm:mx-5 mt-3 text-caption text-slate-500 flex items-center gap-1">
            <UserRound className="w-3.5 h-3.5" /> {t('Uses {0}\'s readings, confirmed medicines and records.', active?.family_member_name || person)}
          </p>
        )}

        <div className="flex-1 overflow-y-auto px-4 sm:px-5 py-4 space-y-4" aria-live="polite">
          {loadingThread ? (
            <p className="text-secondary text-slate-500">{t('Loading conversation…')}</p>
          ) : !active && messages.length === 0 ? (
            <div className="space-y-5">
              <div>
                <h2 className="text-section text-slate-900">{t('Understand {0} health', activeMember ? t("{0}'s", person) : t('your'))}</h2>
                <p className="text-secondary text-slate-600">{t('Choose what the assistant may use, then ask. It explains; it does not diagnose or prescribe.')}</p>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3" role="radiogroup" aria-label={t('What should the assistant use?')}>
                {(
                  [
                    ['RECORDS', MessageSquare, activeMember ? t("{0}'s records", person) : t('My records'), t('Readings, confirmed medicines and records.')],
                    ['DOCUMENT', FileText, t('Explain a record'), t('One record only, with its source.')],
                    ['GENERAL', BookOpen, t('General question'), t('No records attached. Not personal advice.')],
                  ] as const
                ).map(([key, Icon, label, hint]) => (
                  <button
                    key={key}
                    type="button"
                    role="radio"
                    aria-checked={mode === key}
                    onClick={() => setMode(key)}
                    className={`text-left p-3 rounded-xl border ${mode === key ? 'border-medivault-primary bg-teal-50' : 'border-slate-200 hover:bg-slate-50'}`}
                  >
                    <Icon className="w-5 h-5 text-medivault-primary mb-1" />
                    <span className="block text-label text-slate-900">{label}</span>
                    <span className="block text-caption text-slate-600">{hint}</span>
                  </button>
                ))}
              </div>
              {mode === 'DOCUMENT' && (
                <label className="block">
                  <span className="text-caption text-slate-600">{t('Record to explain')}</span>
                  <select
                    value={recordId}
                    onChange={(e) => setRecordId(e.target.value)}
                    className="w-full px-3 min-h-touch border border-slate-300 rounded-xl text-body bg-white"
                  >
                    <option value="">{records === null ? t('Loading records…') : records.length ? t('Choose a record') : t('No processed records yet')}</option>
                    {(records || []).map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.title || t('Untitled record')} · {r.document_date}
                        {r.user_confirmed ? '' : t(' · not yet reviewed')}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <div>
                <h3 className="text-label text-slate-700 mb-2">{t('Suggested questions')}</h3>
                <div className="flex flex-col gap-2">
                  {SUGGESTIONS[mode].map((sgt) => (
                    <button
                      key={sgt.en}
                      type="button"
                      onClick={() => send(lang === 'bn' ? sgt.bn : sgt.en)}
                      disabled={mode === 'DOCUMENT' && !recordId}
                      className="text-left px-3 py-2 rounded-xl border border-slate-200 text-secondary text-slate-800 hover:bg-teal-50 hover:border-teal-300 disabled:opacity-50"
                    >
                      {lang === 'bn' ? sgt.bn : sgt.en}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            messages.map((m) => (
              <div key={m.id} className={`flex flex-col ${m.sender === 'USER' ? 'items-end' : 'items-start'}`}>
                <div
                  className={`max-w-[92%] sm:max-w-[80%] rounded-2xl px-4 py-3 ${
                    m.sender === 'USER' ? 'bg-medivault-primary text-white rounded-br-none' : 'bg-slate-50 text-slate-800 border border-slate-200 rounded-bl-none'
                  }`}
                >
                  {m.sender === 'USER' ? (
                    <p className="whitespace-pre-wrap text-body">{m.content}</p>
                  ) : (
                    <>
                      <span className="inline-block mb-1.5 text-caption font-semibold px-2 py-0.5 rounded-full bg-white text-slate-600 border border-slate-200">
                        {m.isRefusal ? t('MediVault') : t('AI-generated · not a diagnosis')}
                      </span>
                      <MarkdownRenderer content={m.content} className="text-secondary" />
                      {(m.citations || []).length > 0 && (
                        <ol className="mt-3 pt-2 border-t border-slate-200 space-y-1" aria-label={t('Sources')}>
                          {(m.citations || []).map((c) => (
                            <li key={c.document_id} className="text-caption">
                              <Link to={`/patient/records/${c.document_id}`} className="text-medivault-primaryDark hover:underline">
                                [{citedOrder.indexOf(c.document_id) + 1}] {c.document_title}
                                {c.document_date ? ` · ${c.document_date}` : ''}
                              </Link>
                            </li>
                          ))}
                        </ol>
                      )}
                    </>
                  )}
                </div>
                <span className="text-caption text-slate-400 mt-1 px-1">{m.timestamp}</span>
              </div>
            ))
          )}
          {sending && <p className="text-secondary text-slate-500" role="status">{t('Thinking…')}</p>}
          <div ref={endRef} />
        </div>

        <div className="px-4 sm:px-5 py-2 border-t border-slate-100 text-caption text-slate-500 flex items-start gap-1.5">
          <ShieldCheck className="w-4 h-4 shrink-0 text-medivault-primary" /> {t('MediVault explains and educates. It does not diagnose, prescribe or change doses. In an emergency call 999.')}
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            send(input);
          }}
          className="px-4 sm:px-5 pb-4 flex gap-2"
        >
          <label className="sr-only" htmlFor="ask-input">{t('Your question')}</label>
          <input
            id="ask-input"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            maxLength={2000}
            placeholder={active ? t('Ask a follow-up…') : t('Ask a question…')}
            className="flex-1 min-w-0 px-3 min-h-touch border border-slate-300 rounded-xl text-body"
          />
          <button
            type="submit"
            disabled={sending || !input.trim() || (!active && mode === 'DOCUMENT' && !recordId)}
            className="inline-flex items-center gap-1 px-4 min-h-touch rounded-xl bg-medivault-primary text-white text-label hover:bg-medivault-primaryDark disabled:bg-medivault-disabled disabled:text-medivault-disabledText"
          >
            <Send className="w-4 h-4" /> {t('Send')}
          </button>
        </form>
      </section>

      <ConfirmDialog
        isOpen={!!deleting}
        title={t('Delete this conversation?')}
        confirmLabel={t('Delete')}
        tone="danger"
        onConfirm={removeConversation}
        onCancel={() => setDeleting(null)}
      >
        <p>{t('“{0}” and its messages are removed. Your records are not affected.', deleting?.title)}</p>
      </ConfirmDialog>
    </main>
  );
};
