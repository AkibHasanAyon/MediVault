import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ClipboardList, FileDown, Search } from 'lucide-react';
import { EmptyState, ErrorRetry, LoadingBlock } from '../../components/common/States';
import { prescriptionsApi, PrescriptionSummary } from '../../api/prescriptions';
import { getApiErrorMessage } from '../../utils/apiError';
import { useToast } from '../../context/ToastContext';
import { t, pl, dateLocale } from '../../i18n';

/** Doctor prescription history (Designs D14): everything this doctor has signed, with PDFs. */
export const DoctorPrescriptionsPage: React.FC = () => {
  const { showToast } = useToast();
  const [items, setItems] = useState<PrescriptionSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [downloading, setDownloading] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setItems(await prescriptionsApi.listPrescriptions());
      setError(null);
    } catch (err) {
      setError(getApiErrorMessage(err, t('Prescriptions could not be loaded.')));
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = [...(items || [])].sort((a, b) => b.created_at.localeCompare(a.created_at));
    if (!q) return list;
    return list.filter(
      (rx) =>
        rx.patient_name?.toLowerCase().includes(q) ||
        rx.diagnosis?.toLowerCase().includes(q) ||
        rx.medications.some((m) => `${m.brand_name} ${m.generic_name}`.toLowerCase().includes(q)),
    );
  }, [items, query]);

  const download = async (id: string) => {
    setDownloading(id);
    try {
      await prescriptionsApi.downloadPdf(id);
    } catch (err) {
      showToast(getApiErrorMessage(err, t('Could not download the PDF.')), 'error');
    } finally {
      setDownloading(null);
    }
  };

  return (
    <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-page-title text-slate-900 flex items-center gap-2">
          <ClipboardList className="w-6 h-6 text-medivault-primary" /> {t('Prescriptions')}
        </h1>
        <label className="relative w-full sm:w-72">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('Search patient, diagnosis or medicine')}
            aria-label={t('Search prescriptions')}
            className="w-full pl-9 pr-3 min-h-touch rounded-xl border border-slate-200 text-body bg-white"
          />
        </label>
      </div>

      {error && <ErrorRetry message={error} onRetry={load} />}
      {items === null && !error ? (
        <LoadingBlock label={t('Loading prescriptions…')} />
      ) : filtered.length === 0 ? (
        <EmptyState
          title={query ? t('No prescriptions match your search') : t('No prescriptions yet')}
          description={query ? undefined : t('Prescriptions you sign in the chamber appear here.')}
        />
      ) : (
        <ul className="space-y-3">
          {filtered.map((rx) => (
            <li key={rx.id} className="bg-white rounded-card border border-slate-200 p-4 flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-card-title text-slate-900">{rx.patient_name}</p>
                <p className="text-secondary text-slate-600">{rx.diagnosis}</p>
                <p className="text-caption text-slate-500 mt-1">
                  {t('{0} · {1} medicine{2}{3}{4}', new Date(rx.created_at).toLocaleString(dateLocale()), rx.medications.length, pl(rx.medications.length), rx.clinic_name ? ` · ${rx.clinic_name}` : '', rx.follow_up_date ? t(' · Follow-up {0}', rx.follow_up_date) : '')}
                </p>
                <p className="text-caption text-slate-500 mt-1 truncate">
                  {rx.medications.map((m) => `${m.brand_name} ${m.strength} (${m.frequency})`).join(' · ')}
                </p>
              </div>
              <button
                onClick={() => download(rx.id)}
                disabled={downloading === rx.id}
                className="px-4 min-h-touch rounded-xl bg-slate-900 text-white text-label hover:bg-slate-800 disabled:opacity-50 flex items-center gap-2"
              >
                <FileDown className="w-4 h-4" /> {downloading === rx.id ? t('Preparing…') : 'PDF'}
              </button>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
};
