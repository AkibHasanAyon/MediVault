import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, Circle, Loader2, AlertTriangle, RefreshCw, FileText, Edit3, Trash2, CalendarRange, ShieldCheck, Bot } from 'lucide-react';
import { documentsApi, MedicalDocument } from '../../api/documents';
import { ErrorRetry, LoadingBlock } from '../../components/common/States';
import { ConfirmDialog } from '../../components/common/ConfirmDialog';
import { DocumentPreview } from '../../components/patient/DocumentPreview';
import { RecordReview } from '../../components/patient/RecordReview';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { getApiErrorMessage } from '../../utils/apiError';
import {
  docTypeLabel,
  isProcessing,
  isConfirmed,
  ENTITY_GROUPS,
  entityType,
  isLowConfidence,
  PROVENANCE_LABEL,
  dateSourceNote,
  fmtDate,
  fmtDateTime,
} from '../../components/patient/recordUtils';

type Tab = 'structured' | 'original' | 'details';

const STAGES: Array<{ key: string; label: string; detail: string }> = [
  { key: 'UPLOADED', label: 'Uploaded', detail: 'Stored privately in your vault' },
  { key: 'PROCESSING_OCR', label: 'Reading the document', detail: 'Turning the pages into text' },
  { key: 'EXTRACTING_AI', label: 'Finding medicines, results and dates', detail: 'AI extraction — you review it next' },
  { key: 'COMPLETED', label: 'Ready for your review', detail: 'Nothing is added to your medicines until you check it' },
];

/** Staged processing view (design P15), from the real pipeline status. */
const ProcessingStages: React.FC<{ status: MedicalDocument['processing_status'] }> = ({ status }) => {
  const current = status === 'PENDING' ? 1 : status === 'PROCESSING_OCR' ? 1 : status === 'EXTRACTING_AI' ? 2 : 3;
  return (
    <section className="bg-white rounded-card border border-slate-200 p-5 space-y-3" aria-live="polite">
      <h2 className="text-section text-slate-900">Processing</h2>
      <ol className="space-y-3">
        {STAGES.map((s, i) => {
          const done = i < current;
          const active = i === current;
          return (
            <li key={s.key} className="flex items-start gap-3">
              {done ? (
                <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0" />
              ) : active ? (
                <Loader2 className="w-5 h-5 text-medivault-primary animate-spin shrink-0" />
              ) : (
                <Circle className="w-5 h-5 text-slate-300 shrink-0" />
              )}
              <span>
                <span className={`block text-body ${active ? 'font-semibold text-slate-900' : done ? 'text-slate-800' : 'text-slate-500'}`}>
                  {s.label}
                  {active && status === 'PENDING' ? ' · waiting to start' : active ? ' · in progress' : done ? ' · done' : ''}
                </span>
                <span className="block text-caption text-slate-500">{s.detail}</span>
              </span>
            </li>
          );
        })}
      </ol>
      <p className="text-caption text-slate-500">This page updates by itself. You can leave and come back.</p>
    </section>
  );
};

/** One record: structured data / original / details, review, delete (design P15–P18a). */
export const PatientRecordDetailPage: React.FC = () => {
  const { documentId = '' } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { showToast } = useToast();
  const [doc, setDoc] = useState<MedicalDocument | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('structured');
  const [mode, setMode] = useState<'view' | 'review' | 'saved'>('view');
  const [retrying, setRetrying] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(async () => {
    try {
      setDoc(await documentsApi.getDocument(documentId));
      setError(null);
    } catch (err) {
      setError(getApiErrorMessage(err, 'This record could not be loaded.'));
    }
  }, [documentId]);

  useEffect(() => {
    load();
  }, [load]);

  // Poll while the pipeline runs.
  const processing = doc ? isProcessing(doc) : false;
  useEffect(() => {
    if (!processing) return;
    const id = window.setInterval(load, 3000);
    return () => window.clearInterval(id);
  }, [processing, load]);

  const retry = async () => {
    if (!doc) return;
    setRetrying(true);
    try {
      await documentsApi.retryDocument(doc.id);
      await load();
    } catch (err) {
      showToast(getApiErrorMessage(err, 'Could not restart processing.'), 'error');
    } finally {
      setRetrying(false);
    }
  };

  const remove = async () => {
    if (!doc) return;
    setDeleting(true);
    try {
      await documentsApi.deleteDocument(doc.id);
      showToast('Record deleted');
      navigate('/patient/records', { replace: true });
    } catch (err) {
      showToast(getApiErrorMessage(err, 'Could not delete this record.'), 'error');
      setDeleting(false);
      setConfirmDelete(false);
    }
  };

  if (error) {
    return (
      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-4">
        <BackLink />
        <ErrorRetry message={error} onRetry={load} />
      </main>
    );
  }
  if (!doc) {
    return (
      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6">
        <LoadingBlock label="Loading record…" />
      </main>
    );
  }

  const confirmed = isConfirmed(doc);
  const completed = doc.processing_status === 'COMPLETED';
  const failed = doc.processing_status === 'FAILED';
  const entities = doc.extracted_entities || [];
  const person = doc.family_member_name || user?.full_name || 'your';

  return (
    <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-5">
      <BackLink />

      <header className="space-y-2">
        <h1 className="text-page-title text-slate-900 flex items-start gap-2">
          <FileText className="w-6 h-6 text-medivault-primary mt-1 shrink-0" />
          <span className="min-w-0 break-words">{doc.title || docTypeLabel(doc.document_type)}</span>
        </h1>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-caption font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200">{docTypeLabel(doc.document_type)}</span>
          {completed && (
            <span
              className={`text-caption font-semibold px-2 py-0.5 rounded-full border ${
                confirmed ? 'bg-emerald-50 text-emerald-800 border-emerald-200' : 'bg-amber-50 text-amber-900 border-amber-200'
              }`}
            >
              {confirmed ? 'User-confirmed' : 'AI-extracted · not yet reviewed'}
            </span>
          )}
          {doc.family_member_name && (
            <span className="text-caption font-semibold px-2 py-0.5 rounded-full bg-amber-50 text-amber-900 border border-amber-200">{doc.family_member_name}</span>
          )}
        </div>
        <p className="text-secondary text-slate-600">
          {fmtDate(doc.document_date)} <span className="text-slate-400">({dateSourceNote(doc)})</span>
          {doc.issuing_clinic_name ? ` · ${doc.issuing_clinic_name}` : ''}
          {doc.issuing_doctor_name ? ` · ${doc.issuing_doctor_name}` : ''}
        </p>
      </header>

      {processing && <ProcessingStages status={doc.processing_status} />}

      {failed && (
        <section className="bg-white rounded-card border border-rose-200 p-5 space-y-3" role="alert">
          <h2 className="text-section text-rose-800 flex items-center gap-2">
            <AlertTriangle className="w-5 h-5" /> This document could not be read
          </h2>
          <p className="text-body text-slate-700">{doc.error_message || 'Processing failed.'} The original is still stored and you can view it below.</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={retry} disabled={retrying} className="inline-flex items-center gap-2 px-4 min-h-touch rounded-xl bg-medivault-primary text-white text-label hover:bg-medivault-primaryDark disabled:opacity-60">
              <RefreshCw className={`w-4 h-4 ${retrying ? 'animate-spin' : ''}`} /> {retrying ? 'Restarting…' : 'Try reading it again'}
            </button>
            <button type="button" onClick={() => setConfirmDelete(true)} className="px-4 min-h-touch rounded-xl border border-slate-300 text-label text-rose-700 hover:bg-rose-50">
              Delete and upload a clearer copy
            </button>
          </div>
        </section>
      )}

      {mode === 'saved' ? (
        <section className="bg-white rounded-card border border-emerald-200 p-5 space-y-4" aria-live="polite">
          <h2 className="text-section text-slate-900 flex items-center gap-2">
            <CheckCircle2 className="w-6 h-6 text-emerald-700" /> Record saved
          </h2>
          <p className="text-body text-slate-700">
            Added to {doc.family_member_name ? `${doc.family_member_name}'s` : 'your'} timeline · {docTypeLabel(doc.document_type)} · document date{' '}
            {fmtDate(doc.document_date)} · uploaded {fmtDateTime(doc.created_at)}.
          </p>
          <dl className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="rounded-xl border border-slate-200 p-3">
              <dt className="text-caption text-slate-500">Original document</dt>
              <dd className="text-body text-slate-900">Preserved unchanged</dd>
            </div>
            <div className="rounded-xl border border-slate-200 p-3">
              <dt className="text-caption text-slate-500">Extracted details</dt>
              <dd className="text-body text-slate-900">
                Checked by {user?.full_name || 'you'} · {fmtDateTime(doc.confirmed_at)}
              </dd>
            </div>
            <div className="rounded-xl border border-slate-200 p-3">
              <dt className="text-caption text-slate-500">Clinical verification</dt>
              <dd className="text-body text-slate-900">Not performed by the app</dd>
            </div>
          </dl>
          {entities.some((e) => entityType(e) === 'MEDICATION') && (
            <p className="text-secondary text-slate-700">
              Medicines from this record appear under Medications for you to confirm before any reminders start.
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => setMode('view')} className="px-4 min-h-touch rounded-xl bg-medivault-primary text-white text-label hover:bg-medivault-primaryDark">
              View record
            </button>
            <Link to="/patient/timeline" className="inline-flex items-center gap-2 px-4 min-h-touch rounded-xl border border-slate-300 text-label text-slate-800 hover:bg-slate-50">
              <CalendarRange className="w-4 h-4" /> Open medical timeline
            </Link>
            <Link to="/patient/records" className="inline-flex items-center px-4 min-h-touch rounded-xl text-label text-medivault-primaryDark hover:underline">
              Back to records
            </Link>
          </div>
        </section>
      ) : mode === 'review' ? (
        <RecordReview
          doc={doc}
          onCancel={() => setMode('view')}
          onSaved={(updated) => {
            setDoc(updated);
            setMode('saved');
            window.scrollTo({ top: 0 });
          }}
        />
      ) : (
        <>
          {completed && !confirmed && (
            <section className="rounded-card border border-amber-200 bg-amber-50 p-4 flex flex-wrap items-center gap-3 justify-between">
              <p className="text-body text-amber-900 max-w-2xl">
                Check these AI-extracted details against the original before they are used in your timeline and summaries.
                {entities.some((e) => isLowConfidence(e, doc)) ? ' Some fields have low confidence.' : ''}
              </p>
              <button type="button" onClick={() => setMode('review')} className="px-5 min-h-touch rounded-xl bg-medivault-primary text-white text-label hover:bg-medivault-primaryDark">
                Review &amp; confirm
              </button>
            </section>
          )}

          <div role="tablist" aria-label="Record views" className="flex gap-1 p-1 bg-white border border-slate-200 rounded-xl w-full sm:w-fit overflow-x-auto">
            {(
              [
                ['structured', 'Structured data'],
                ['original', 'Original'],
                ['details', 'Details'],
              ] as Array<[Tab, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                id={`tab-${key}`}
                aria-selected={tab === key}
                aria-controls={`panel-${key}`}
                onClick={() => setTab(key)}
                className={`flex-1 sm:flex-none px-4 min-h-touch rounded-lg text-label whitespace-nowrap ${
                  tab === key ? 'bg-teal-50 text-medivault-primaryDark' : 'text-slate-600 hover:bg-slate-50'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <section id={`panel-${tab}`} role="tabpanel" aria-labelledby={`tab-${tab}`} className="bg-white rounded-card border border-slate-200 p-5">
            {tab === 'structured' && <StructuredData doc={doc} />}
            {tab === 'original' && <DocumentPreview fileUrl={doc.file_url} title={doc.title || 'record'} />}
            {tab === 'details' && <Details doc={doc} person={person} />}
          </section>

          <div className="flex flex-wrap gap-2">
            {completed && confirmed && (
              <button type="button" onClick={() => setMode('review')} className="inline-flex items-center gap-2 px-4 min-h-touch rounded-xl border border-slate-300 bg-white text-label text-slate-800 hover:bg-slate-50">
                <Edit3 className="w-4 h-4" /> Edit fields
              </button>
            )}
            <Link to="/patient/timeline" className="inline-flex items-center gap-2 px-4 min-h-touch rounded-xl border border-slate-300 bg-white text-label text-slate-800 hover:bg-slate-50">
              <CalendarRange className="w-4 h-4" /> Medical timeline
            </Link>
            {completed && entities.length > 0 && (
              <Link
                to={`/patient/ask?document=${doc.id}`}
                className="inline-flex items-center gap-2 px-4 min-h-touch rounded-xl border border-slate-300 bg-white text-label text-slate-800 hover:bg-slate-50"
              >
                <Bot className="w-4 h-4" /> Ask AI about this record
              </Link>
            )}
            <button type="button" onClick={() => setConfirmDelete(true)} className="inline-flex items-center gap-2 px-4 min-h-touch rounded-xl border border-slate-300 bg-white text-label text-rose-700 hover:bg-rose-50 sm:ml-auto">
              <Trash2 className="w-4 h-4" /> Delete record
            </button>
          </div>
        </>
      )}

      <ConfirmDialog
        isOpen={confirmDelete}
        title="Delete this record?"
        confirmLabel="Delete record"
        cancelLabel="Keep record"
        tone="danger"
        busy={deleting}
        onConfirm={remove}
        onCancel={() => setConfirmDelete(false)}
      >
        <p>
          “{doc.title || 'Untitled record'}” ({fmtDate(doc.document_date)}{doc.family_member_name ? `, ${doc.family_member_name}` : ''}) and its original
          file will be permanently removed. No other family profile is affected.
        </p>
        <p className="mt-2">
          Medicines from this record that you have not confirmed are removed too; medicines you already confirmed stay on your list. A doctor
          with an active sharing pass will no longer see this record.
        </p>
      </ConfirmDialog>
    </main>
  );
};

const BackLink: React.FC = () => (
  <Link to="/patient/records" className="inline-flex items-center gap-1 text-label text-medivault-primaryDark hover:underline">
    <ArrowLeft className="w-4 h-4" /> All records
  </Link>
);

const StructuredData: React.FC<{ doc: MedicalDocument }> = ({ doc }) => {
  const entities = doc.extracted_entities || [];
  if (isProcessing(doc)) return <p className="text-body text-slate-600">Details appear here once the document has been read.</p>;
  if (entities.length === 0) {
    return (
      <p className="text-body text-slate-600">
        No medicines, results or diagnoses were found in this document. The original is still stored — open the Original tab to view it.
      </p>
    );
  }
  const groups = ENTITY_GROUPS.map((g) => ({ ...g, items: entities.filter((e) => entityType(e) === g.type) }))
    .concat([{ type: 'OTHER', label: 'Other findings', add: '', items: entities.filter((e) => !ENTITY_GROUPS.some((g) => g.type === entityType(e))) }])
    .filter((g) => g.items.length > 0);
  return (
    <div className="space-y-5">
      {groups.map((g) => (
        <div key={g.type}>
          <h2 className="text-card-title text-slate-900 mb-2">
            {g.label} <span className="text-caption text-slate-500 font-normal">({g.items.length})</span>
          </h2>
          <ul className="divide-y divide-slate-100 border border-slate-200 rounded-xl">
            {g.items.map((e, i) => {
              const low = isLowConfidence(e, doc);
              const lab = entityType(e) === 'LAB_TEST';
              return (
                <li key={e.id || i} className={`p-3 ${low ? 'bg-amber-50/60' : ''}`}>
                  <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                    <span className="text-body font-semibold text-slate-900">{e.entity_name || 'Unnamed item'}</span>
                    {(e.entity_value || e.unit) && (
                      <span className={`text-body font-semibold tabular-nums ${e.is_abnormal ? 'text-rose-700' : 'text-slate-900'}`}>
                        {[e.entity_value, e.unit].filter(Boolean).join(' ')}
                        {e.is_abnormal ? ' · outside range' : ''}
                      </span>
                    )}
                  </div>
                  {lab && (
                    <p className="text-caption text-slate-600 mt-0.5">
                      Reference range: {e.reference_range ? e.reference_range : <span className="italic">not provided by source</span>}
                      {!e.unit && e.entity_value ? ' · unit not stated' : ''}
                    </p>
                  )}
                  <p className="text-caption text-slate-500 mt-0.5">
                    {low ? (
                      <span className="font-semibold text-amber-900">Low confidence — check against the original</span>
                    ) : (
                      PROVENANCE_LABEL[e.provenance || ''] || ''
                    )}
                  </p>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
      <p className="text-caption text-slate-500 flex items-start gap-1">
        <ShieldCheck className="w-4 h-4 shrink-0" /> Values are copied from the document, not interpreted. Ask your doctor what they mean for you.
      </p>
    </div>
  );
};

const Details: React.FC<{ doc: MedicalDocument; person: string }> = ({ doc, person }) => {
  const [showText, setShowText] = useState(false);
  const rows: Array<[string, React.ReactNode]> = [
    ['Whose record', person],
    ['Record type', docTypeLabel(doc.document_type)],
    ['Document date', `${fmtDate(doc.document_date)} (${dateSourceNote(doc)})`],
    ['Doctor', doc.issuing_doctor_name || 'Not stated'],
    ['Clinic, hospital or lab', doc.issuing_clinic_name || 'Not stated'],
    ['Uploaded', fmtDateTime(doc.created_at)],
    [
      'Extracted details',
      isConfirmed(doc)
        ? `Checked by you${doc.confirmed_at ? ` · ${fmtDateTime(doc.confirmed_at)}` : ''}`
        : doc.processing_status === 'COMPLETED'
        ? 'AI-extracted · not yet reviewed'
        : doc.processing_status === 'FAILED'
        ? 'Could not be read'
        : 'Being processed',
    ],
    ['Clinical verification', 'Not performed by the app'],
  ];
  const text = doc.raw_ocr_text || doc.ocr_raw_text;
  return (
    <div className="space-y-4">
      <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3">
        {rows.map(([k, v]) => (
          <div key={k}>
            <dt className="text-caption text-slate-500">{k}</dt>
            <dd className="text-body text-slate-900">{v}</dd>
          </div>
        ))}
      </dl>
      {text && (
        <div>
          <button type="button" onClick={() => setShowText((s) => !s)} className="text-label text-medivault-primaryDark hover:underline">
            {showText ? 'Hide text read from the page' : 'Show text read from the page'}
          </button>
          {showText && (
            <pre className="mt-2 max-h-96 overflow-auto whitespace-pre-wrap text-caption text-slate-700 bg-slate-50 border border-slate-200 rounded-xl p-3">{text}</pre>
          )}
        </div>
      )}
    </div>
  );
};
