import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { FileBarChart, FileDown, Sparkles, Info, Share2 } from 'lucide-react';
import { ReportShareDialog } from '../../components/patient/ReportShareDialog';
import { EmptyState, ErrorRetry, LoadingBlock } from '../../components/common/States';
import { reportsApi, MonthlyReport } from '../../api/reports';
import { getApiErrorMessage } from '../../utils/apiError';
import { useToast } from '../../context/ToastContext';
import { t, msg, dateLocale } from '../../i18n';

const monthName = (y: number, m: number) =>
  new Date(y, m - 1, 1).toLocaleDateString(dateLocale(), { month: 'long', year: 'numeric' });

/** The current month and the 11 before it, newest first. */
const recentMonths = () => {
  const now = new Date();
  return Array.from({ length: 12 }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    return { year: d.getFullYear(), month: d.getMonth() + 1 };
  });
};

const NARRATIVE_LABEL: Record<MonthlyReport['narrative_source'], { text: string; Icon: React.FC<{ className?: string }> }> = {
  AI: { text: msg('AI-generated summary • not a diagnosis'), Icon: Sparkles },
  TEMPLATE: { text: msg('Computed from your readings • not AI-generated'), Icon: Info },
  INSUFFICIENT: { text: msg('Not enough readings for a summary'), Icon: Info },
};

/** Monthly health reports (Designs P29): generate, read and download. */
export const PatientReportsPage: React.FC = () => {
  const { showToast } = useToast();
  const [reports, setReports] = useState<MonthlyReport[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const months = useMemo(recentMonths, []);
  const [selected, setSelected] = useState(`${months[0].year}-${months[0].month}`);
  const [generating, setGenerating] = useState(false);
  const [downloading, setDownloading] = useState<string | null>(null);
  const [sharing, setSharing] = useState<MonthlyReport | null>(null);

  const load = useCallback(async () => {
    try {
      setReports(await reportsApi.list());
      setError(null);
    } catch (err) {
      setError(getApiErrorMessage(err, t('Your reports could not be loaded.')));
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const generate = async () => {
    const [y, m] = selected.split('-').map(Number);
    setGenerating(true);
    try {
      const rep = await reportsApi.generate(y, m);
      showToast(t('{0} report is ready.', monthName(rep.report_year, rep.report_month)));
      await load();
    } catch (err) {
      showToast(getApiErrorMessage(err, t('Could not create the report.')), 'error');
    } finally {
      setGenerating(false);
    }
  };

  const download = async (rep: MonthlyReport) => {
    setDownloading(rep.id);
    try {
      await reportsApi.downloadPdf(rep);
    } catch (err) {
      showToast(getApiErrorMessage(err, t('Could not download the PDF.')), 'error');
    } finally {
      setDownloading(null);
    }
  };

  const sorted = [...(reports || [])].sort((a, b) => b.report_year - a.report_year || b.report_month - a.report_month);
  const existing = new Set(sorted.map((r) => `${r.report_year}-${r.report_month}`));

  return (
    <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
      <h1 className="text-page-title text-slate-900 flex items-center gap-2">
        <FileBarChart className="w-6 h-6 text-medivault-primary" /> {t('Monthly reports')}
      </h1>

      <section className="bg-white rounded-card border border-slate-200 p-4 sm:p-5 flex flex-wrap items-end gap-3">
        <label className="block">
          <span className="block text-label text-slate-700 mb-1">{t('Month')}</span>
          <select
            value={selected}
            onChange={(e) => setSelected(e.target.value)}
            className="p-2.5 min-h-touch border border-slate-300 rounded-xl text-body"
          >
            {months.map(({ year, month }) => (
              <option key={`${year}-${month}`} value={`${year}-${month}`}>
                {monthName(year, month)}
                {existing.has(`${year}-${month}`) ? ' (update)' : ''}
              </option>
            ))}
          </select>
        </label>
        <button
          onClick={generate}
          disabled={generating}
          className="px-5 min-h-touch rounded-xl bg-medivault-primary text-white text-label hover:bg-medivault-primaryDark disabled:opacity-50"
        >
          {generating ? t('Preparing report…') : existing.has(selected) ? t('Update report') : t('Create report')}
        </button>
        <p className="text-caption text-slate-500 basis-full">
          {t('A report summarises your glucose and blood pressure readings, danger alerts and medicine adherence for one month. It needs at least 5 readings to include a trend summary.')}
        </p>
      </section>

      {error && <ErrorRetry message={error} onRetry={load} />}
      {reports === null && !error ? (
        <LoadingBlock label={t('Loading reports…')} />
      ) : sorted.length === 0 ? (
        <EmptyState title={t('No reports yet')} description={t('Choose a month above and create your first report.')} />
      ) : (
        <ul className="space-y-3">
          {sorted.map((r) => {
            const label = NARRATIVE_LABEL[r.narrative_source] || NARRATIVE_LABEL.TEMPLATE;
            return (
              <li key={r.id} className="bg-white rounded-card border border-slate-200 p-4 sm:p-5 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="text-card-title text-slate-900">{monthName(r.report_year, r.report_month)}</h2>
                    <p className="text-caption text-slate-500">{t('Created {0}', new Date(r.created_at).toLocaleString(dateLocale()))}</p>
                  </div>
                  <div className="flex gap-2">
                    <button
                      onClick={() => setSharing(r)}
                      className="px-4 min-h-touch rounded-xl border border-slate-300 text-label text-slate-800 hover:bg-slate-50 flex items-center gap-2"
                    >
                      <Share2 className="w-4 h-4" /> {t('Share')}
                    </button>
                    <button
                      onClick={() => download(r)}
                      disabled={downloading === r.id}
                      className="px-4 min-h-touch rounded-xl bg-slate-900 text-white text-label hover:bg-slate-800 disabled:opacity-50 flex items-center gap-2"
                    >
                      <FileDown className="w-4 h-4" /> {downloading === r.id ? t('Preparing…') : 'PDF'}
                    </button>
                  </div>
                </div>
                <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-secondary">
                  <div className="p-3 rounded-xl bg-slate-50">
                    <dt className="text-caption text-slate-500">{t('Glucose readings')}</dt>
                    <dd className="text-body font-semibold text-slate-900">{r.glucose_readings_count}</dd>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50">
                    <dt className="text-caption text-slate-500">{t('Average glucose')}</dt>
                    <dd className="text-body font-semibold text-slate-900">
                      {r.glucose_average_mmol != null && !r.is_insufficient_data ? t('{0} mmol/L', r.glucose_average_mmol) : '—'}
                    </dd>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50">
                    <dt className="text-caption text-slate-500">{t('BP readings')}</dt>
                    <dd className="text-body font-semibold text-slate-900">{r.bp_readings_count}</dd>
                  </div>
                  <div className={`p-3 rounded-xl ${r.danger_alerts_count > 0 ? 'bg-rose-50' : 'bg-slate-50'}`}>
                    <dt className="text-caption text-slate-500">{t('Danger alerts')}</dt>
                    <dd className={`text-body font-semibold ${r.danger_alerts_count > 0 ? 'text-rose-700' : 'text-slate-900'}`}>
                      {r.danger_alerts_count}
                    </dd>
                  </div>
                </dl>
                <div className={`p-3 rounded-xl border ${r.is_insufficient_data ? 'border-amber-200 bg-amber-50' : 'border-slate-200 bg-white'}`}>
                  <p className="text-caption font-semibold text-slate-600 flex items-center gap-1 mb-1">
                    <label.Icon className="w-3.5 h-3.5" /> {t(label.text)}
                  </p>
                  <p className="text-secondary text-slate-800 whitespace-pre-line">{r.ai_summary_narrative}</p>
                </div>
                <p className="text-caption text-slate-500">
                  {t('Medicine doses: {0}. Doses with no "Taken" or "Skipped" entry count as not taken.', r.doses_scheduled
                    ? t('{0} of {1} scheduled doses taken ({2}%)', r.doses_taken ?? 0, r.doses_scheduled, r.adherence_percentage ?? 0)
                    : r.adherence_percentage != null
                    ? t('{0}% taken', r.adherence_percentage)
                    : t('no scheduled doses this month'))}
                </p>
              </li>
            );
          })}
        </ul>
      )}
      <ReportShareDialog report={sharing} title={sharing ? monthName(sharing.report_year, sharing.report_month) : ''} onClose={() => setSharing(null)} />
    </main>
  );
};
