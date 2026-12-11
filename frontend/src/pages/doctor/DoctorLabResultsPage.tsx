import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ExternalLink, CheckCircle2 } from 'lucide-react';
import { labsApi, LabOrder } from '../../api/labs';
import { openDocumentFile } from '../../api/documents';
import { ErrorRetry, LoadingBlock, EmptyState } from '../../components/common/States';
import { useToast } from '../../context/ToastContext';
import { getApiErrorMessage } from '../../utils/apiError';
import { t, dateLocale } from '../../i18n';

type Filter = 'new' | 'open' | 'reviewed' | 'all';
const d = (iso: string | null) => (iso ? new Date(iso.length === 10 ? `${iso}T00:00:00` : iso).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short', year: 'numeric' }) : '—');

/** Lab notifications (Design D11): results patients attached to your orders, waiting for review. */
export const DoctorLabResultsPage: React.FC = () => {
  const { showToast } = useToast();
  const [params, setParams] = useSearchParams();
  const [filter, setFilter] = useState<Filter>('new');
  const [rows, setRows] = useState<LabOrder[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<LabOrder | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const load = async () => {
    try {
      setRows(await labsApi.doctorOrders(filter));
      setError(null);
    } catch (err) {
      setError(getApiErrorMessage(err, t('Lab results could not be loaded.')));
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter]);

  const show = async (id: string) => {
    try {
      setOpen(await labsApi.get(id));
      setNote('');
      setParams({ order: id });
    } catch (err) {
      showToast(getApiErrorMessage(err, t('This order could not be opened.')), 'error');
    }
  };

  useEffect(() => {
    const id = params.get('order');
    if (id && open?.id !== id) show(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const review = async () => {
    if (!open) return;
    setBusy(true);
    try {
      setOpen(await labsApi.review(open.id, note.trim()));
      showToast(t('Marked reviewed. The patient is notified.'));
      load();
    } catch (err) {
      showToast(getApiErrorMessage(err, t('Could not mark reviewed.')), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-5">
      <header>
        <h1 className="text-page-title text-slate-900">{t('Lab results')}</h1>
        <p className="text-secondary text-slate-600">{t('Tests you ordered and the results patients attached. Testing happens outside MediVault.')}</p>
      </header>
      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={t('Show')}>
        {(
          [
            ['new', t('New results')],
            ['open', t('Waiting for result')],
            ['reviewed', t('Reviewed')],
            ['all', t('All')],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            role="radio"
            aria-checked={filter === k}
            onClick={() => setFilter(k)}
            className={`px-3 min-h-[36px] rounded-full border text-label ${filter === k ? 'bg-medivault-primary text-white border-medivault-primary' : 'bg-white text-slate-700 border-slate-300'}`}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-[1fr_1.2fr] gap-4 items-start">
        <section aria-label={t('Orders')}>
          {error ? (
            <ErrorRetry message={error} onRetry={load} />
          ) : rows === null ? (
            <LoadingBlock label={t('Loading…')} />
          ) : rows.length === 0 ? (
            <EmptyState title={filter === 'new' ? t('No new results') : t('Nothing here')} description={t('Order tests from the consultation\'s Lab tests tab.')} />
          ) : (
            <ul className="space-y-2">
              {rows.map((o) => (
                <li key={o.id}>
                  <button
                    type="button"
                    onClick={() => show(o.id)}
                    aria-current={open?.id === o.id ? 'true' : undefined}
                    className={`w-full text-left bg-white rounded-card border p-3 ${open?.id === o.id ? 'border-medivault-primary' : 'border-slate-200 hover:border-teal-300'}`}
                  >
                    <span className="block text-body font-semibold text-slate-900">
                      {o.person_name} · {o.tests.join(', ')}
                    </span>
                    <span className="block text-caption text-slate-600">
                      {t('Ordered {0}{1}', d(o.ordered_at), o.result ? t(' · document {0} · uploaded {1}', d(o.result.document_date), d(o.result.uploaded_at)) : '')}
                    </span>
                    <span className="block text-caption font-semibold text-slate-700">
                      {o.status === 'RESULT_LINKED' ? t('New · awaiting your review') : o.status === 'REVIEWED' ? t('Reviewed {0}', d(o.reviewed_at)) : o.status === 'ORDERED' ? t('Waiting for the patient to attach a result') : t('Cancelled')}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="bg-white rounded-card border border-slate-200 p-5 space-y-3 lg:sticky lg:top-36" aria-label={t('Result')}>
          {!open ? (
            <p className="text-secondary text-slate-500">{t('Choose an order to see the result.')}</p>
          ) : (
            <>
              <h2 className="text-card-title text-slate-900">
                {open.person_name} · {open.tests.join(', ')}
              </h2>
              {open.notes && <p className="text-caption text-slate-600">{t('Your instructions: {0}', open.notes)}</p>}
              {!open.result ? (
                <p className="text-secondary text-slate-600">{t('No result attached yet.')}</p>
              ) : (
                <>
                  <p className="text-secondary text-slate-700">
                    {t('{0} · document date {1} · {2} · not clinically verified', open.result.title, d(open.result.document_date), open.result.user_confirmed ? t('checked by the patient') : t('AI-extracted, not yet checked by the patient'))}
                  </p>
                  {open.result.document_date < open.ordered_at.slice(0, 10) && (
                    <p className="text-secondary text-amber-900 bg-amber-50 border border-amber-200 rounded-lg p-2">
                      {t('This report is dated {0}, before you ordered the tests ({1}). It may be an older result.', d(open.result.document_date), d(open.ordered_at))}
                    </p>
                  )}
                  {open.result.file_url && (
                    <button type="button" onClick={() => openDocumentFile(open.result!.file_url!)} className="inline-flex items-center gap-1 text-label text-medivault-primaryDark hover:underline">
                      <ExternalLink className="w-4 h-4" /> {t('Open the original')}
                    </button>
                  )}
                  {(open.result.values || []).length > 0 ? (
                    <table className="w-full text-left text-secondary">
                      <thead>
                        <tr className="text-caption text-slate-500 border-b border-slate-200">
                          <th className="py-1 pr-2 font-semibold">{t('Item')}</th>
                          <th className="py-1 pr-2 font-semibold">{t('Value')}</th>
                          <th className="py-1 font-semibold">{t('Reference')}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {(open.result.values || []).map((v, i) => (
                          <tr key={i}>
                            <td className="py-1 pr-2 text-slate-900">{v.name}</td>
                            <td className={`py-1 pr-2 ${v.is_abnormal ? 'text-rose-700 font-semibold' : 'text-slate-800'}`}>
                              {[v.value, v.unit].filter(Boolean).join(' ') || '—'}
                            </td>
                            <td className="py-1 text-slate-600">{v.reference_range || (v.type === 'LAB_TEST' ? t('not provided by source') : '')}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  ) : (
                    <p className="text-secondary text-slate-600">{t('No values were extracted; open the original.')}</p>
                  )}
                  {open.status === 'RESULT_LINKED' ? (
                    <div className="space-y-2">
                      <label className="block">
                        <span className="text-caption text-slate-600">{t('Note to the patient (optional)')}</span>
                        <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={1000} className="w-full px-3 py-2 border border-slate-300 rounded-xl text-body" />
                      </label>
                      <button type="button" onClick={review} disabled={busy} className="inline-flex items-center gap-2 px-5 min-h-touch rounded-xl bg-medivault-primary text-white text-label disabled:opacity-60">
                        <CheckCircle2 className="w-4 h-4" /> {busy ? t('Saving…') : t('Mark reviewed')}
                      </button>
                    </div>
                  ) : open.status === 'REVIEWED' ? (
                    <p className="text-secondary text-emerald-800">
                      {t('Reviewed {0}{1}', d(open.reviewed_at), open.review_note ? ` — “${open.review_note}”` : '')}
                    </p>
                  ) : null}
                </>
              )}
            </>
          )}
        </section>
      </div>
    </main>
  );
};
