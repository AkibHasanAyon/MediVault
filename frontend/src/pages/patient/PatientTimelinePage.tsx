import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, FileText, ClipboardList, Stethoscope, Search, Download, GitCompare } from 'lucide-react';
import { documentsApi, MedicalDocument } from '../../api/documents';
import { prescriptionsApi, PrescriptionSummary } from '../../api/prescriptions';
import { appointmentsApi, Appointment } from '../../api/appointments';
import { useActiveProfile } from '../../context/ActiveProfileContext';
import { ErrorRetry, LoadingBlock, EmptyState } from '../../components/common/States';
import { useToast } from '../../context/ToastContext';
import { getApiErrorMessage } from '../../utils/apiError';
import { docTypeLabel, isConfirmed, fmtDate } from '../../components/patient/recordUtils';
import { t, pl, msg, dateLocale } from '../../i18n';

type Kind = 'REPORT' | 'PRESCRIPTION' | 'VISIT';
interface Event {
  key: string;
  kind: Kind;
  date: string; // YYYY-MM-DD
  title: string;
  subtitle: string;
  badge?: string;
  to?: string;
  rxId?: string;
}

const FILTERS: Array<{ key: 'ALL' | Kind; label: string }> = [
  { key: 'ALL', label: msg('All') },
  { key: 'REPORT', label: msg('Reports') },
  { key: 'PRESCRIPTION', label: msg('Prescriptions') },
  { key: 'VISIT', label: msg('Visits') },
];

const ICON: Record<Kind, React.FC<{ className?: string }>> = { REPORT: FileText, PRESCRIPTION: ClipboardList, VISIT: Stethoscope };

const monthLabel = (d: string) => new Date(`${d.slice(0, 7)}-01T00:00:00`).toLocaleDateString(dateLocale(), { month: 'long', year: 'numeric' });

/**
 * Medical timeline (design P19): uploaded records, prescriptions written in MediVault and completed
 * visits for the person being viewed, newest first, grouped by month. Dates are the document or
 * visit date, not the upload time.
 */
export const PatientTimelinePage: React.FC = () => {
  const { activeId, activeMember } = useActiveProfile();
  const { showToast } = useToast();
  const [events, setEvents] = useState<Event[] | null>(null);
  const [partial, setPartial] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<'ALL' | Kind>('ALL');
  const [q, setQ] = useState('');

  const load = async () => {
    setError(null);
    const [docs, rxs, appts] = await Promise.allSettled([documentsApi.getTimeline(), prescriptionsApi.listPrescriptions(), appointmentsApi.list()]);
    if (docs.status === 'rejected' && rxs.status === 'rejected' && appts.status === 'rejected') {
      setError(getApiErrorMessage(docs.reason, t('Your timeline could not be loaded.')));
      return;
    }
    const mine = (fm?: string | null) => (fm || null) === (activeId || null);
    const out: Event[] = [];
    if (docs.status === 'fulfilled') {
      (docs.value as MedicalDocument[])
        .filter((d) => d.processing_status !== 'FAILED')
        .forEach((d) =>
          out.push({
            key: `d${d.id}`,
            kind: d.document_type === 'PRESCRIPTION' ? 'PRESCRIPTION' : 'REPORT',
            date: d.document_date,
            title: d.title || docTypeLabel(d.document_type),
            subtitle: [docTypeLabel(d.document_type), d.issuing_clinic_name, d.issuing_doctor_name].filter(Boolean).join(' · '),
            badge: d.processing_status === 'COMPLETED' ? (isConfirmed(d) ? t('User-confirmed') : t('Not yet reviewed')) : t('Processing'),
            to: `/patient/records/${d.id}`,
          }),
        );
    }
    if (rxs.status === 'fulfilled') {
      (rxs.value as PrescriptionSummary[])
        .filter((r) => mine(r.family_member))
        .forEach((r) =>
          out.push({
            key: `r${r.id}`,
            kind: 'PRESCRIPTION',
            date: r.created_at.slice(0, 10),
            title: t('Prescription{0}', r.doctor_name ? ` · ${r.doctor_name}` : ''),
            subtitle: [r.diagnosis, r.clinic_name, `${r.medications?.length || 0} medicine${pl(r.medications?.length)}`].filter(Boolean).join(' · '),
            badge: 'Clinician-authored',
            rxId: r.id,
          }),
        );
    }
    if (appts.status === 'fulfilled') {
      (appts.value as Appointment[])
        .filter((a) => a.status === 'COMPLETED' && mine(a.family_member))
        .forEach((a) =>
          out.push({
            key: `a${a.id}`,
            kind: 'VISIT',
            date: a.scheduled_date,
            title: t('Visit · {0}', a.doctor_name),
            subtitle: [a.doctor_specialty, a.clinic_name].filter(Boolean).join(' · '),
            to: '/patient/appointments',
          }),
        );
    }
    out.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
    setPartial([
      ...(docs.status === 'rejected' ? ['records'] : []),
      ...(rxs.status === 'rejected' ? ['prescriptions'] : []),
      ...(appts.status === 'rejected' ? ['visits'] : []),
    ]);
    setEvents(out);
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeId]);

  const groups = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const shown = (events || []).filter(
      (e) => (filter === 'ALL' || e.kind === filter) && (!needle || `${e.title} ${e.subtitle} ${e.date}`.toLowerCase().includes(needle)),
    );
    const byMonth: Array<{ month: string; items: Event[] }> = [];
    shown.forEach((e) => {
      const m = e.date.slice(0, 7);
      const last = byMonth[byMonth.length - 1];
      if (last && last.month === m) last.items.push(e);
      else byMonth.push({ month: m, items: [e] });
    });
    return byMonth;
  }, [events, filter, q]);

  const openRx = async (id: string) => {
    try {
      await prescriptionsApi.downloadPdf(id);
    } catch (err) {
      showToast(getApiErrorMessage(err, t('The prescription PDF could not be opened.')), 'error');
    }
  };

  return (
    <main className="flex-1 max-w-4xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-5">
      <Link to="/patient/records" className="inline-flex items-center gap-1 text-label text-medivault-primaryDark hover:underline">
        <ArrowLeft className="w-4 h-4" /> {t('Records')}
      </Link>
      <header className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
        <div>
          <h1 className="text-page-title text-slate-900">{t('Medical timeline')}</h1>
          <p className="text-secondary text-slate-600">
            {t('{0} records, prescriptions and visits by date. Dates are the document or visit date, not the upload day.', activeMember ? t("{0}'s", activeMember.full_name) : t('Your'))}
          </p>
        </div>
        <Link to="/patient/records/compare" className="inline-flex items-center gap-2 px-4 min-h-touch rounded-xl border border-slate-300 bg-white text-label text-slate-800 hover:bg-slate-50 shrink-0">
          <GitCompare className="w-4 h-4" /> {t('Compare reports')}
        </Link>
      </header>

      <div className="flex flex-col sm:flex-row sm:items-center gap-3">
        <label className="relative w-full sm:w-72">
          <span className="sr-only">{t('Search the timeline')}</span>
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={t('Search events')}
            className="w-full pl-9 pr-3 min-h-touch border border-slate-300 rounded-xl text-body bg-white"
          />
        </label>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label={t('Event type')}>
          {FILTERS.map((f) => (
            <button
              key={f.key}
              type="button"
              aria-pressed={filter === f.key}
              onClick={() => setFilter(f.key)}
              className={`px-3 min-h-[36px] rounded-full border text-label ${
                filter === f.key ? 'bg-medivault-primary text-white border-medivault-primary' : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
              }`}
            >
              {t(f.label)}
            </button>
          ))}
        </div>
      </div>

      {partial.length > 0 && (
        <p className="text-secondary text-amber-900 bg-amber-50 border border-amber-200 rounded-xl p-3">
          {t('Some items could not be loaded ({0}). The timeline below may be incomplete.', partial.join(', '))}
        </p>
      )}

      {error ? (
        <ErrorRetry message={error} onRetry={load} />
      ) : events === null ? (
        <LoadingBlock label={t('Loading timeline…')} />
      ) : groups.length === 0 ? (
        <EmptyState
          title={events.length === 0 ? t('Nothing on the timeline yet') : t('No events match')}
          description={events.length === 0 ? t('Upload a record or visit a MediVault doctor and it will appear here.') : t('Try another filter or search.')}
        />
      ) : (
        groups.map((g) => (
          <section key={g.month} aria-labelledby={`m-${g.month}`}>
            <h2 id={`m-${g.month}`} className="text-card-title text-slate-900 mb-2 flex justify-between">
              <span>{monthLabel(g.month)}</span>
              <span className="text-caption text-slate-500 font-normal">
                {t('{0} event{1}', g.items.length, pl(g.items.length))}
              </span>
            </h2>
            <ol className="relative border-l-2 border-slate-200 ml-2 space-y-3">
              {g.items.map((e) => {
                const Icon = ICON[e.kind];
                const body = (
                  <>
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="text-body font-semibold text-slate-900">{e.title}</span>
                      {e.badge && (
                        <span className="text-caption px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200">{e.badge}</span>
                      )}
                    </span>
                    <span className="block text-caption text-slate-600">
                      {fmtDate(e.date)}
                      {e.subtitle ? ` · ${e.subtitle}` : ''}
                    </span>
                  </>
                );
                return (
                  <li key={e.key} className="ml-5 relative">
                    <span className="absolute -left-[33px] top-3 w-7 h-7 rounded-full bg-white border-2 border-slate-200 flex items-center justify-center">
                      <Icon className="w-4 h-4 text-medivault-primary" />
                    </span>
                    {e.to ? (
                      <Link to={e.to} className="block bg-white rounded-xl border border-slate-200 p-3 hover:border-teal-300">
                        {body}
                      </Link>
                    ) : (
                      <div className="bg-white rounded-xl border border-slate-200 p-3 flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0">{body}</div>
                        {e.rxId && (
                          <button type="button" onClick={() => openRx(e.rxId!)} className="inline-flex items-center gap-1 text-label text-medivault-primaryDark hover:underline">
                            <Download className="w-4 h-4" /> {t('PDF')}
                          </button>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ol>
          </section>
        ))
      )}
    </main>
  );
};
