import React, { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Search, ShieldCheck, FileDown, Lock } from 'lucide-react';
import { registryApi, DoctorPatient, DoctorHistoryPayload } from '../../api/registry';
import { prescriptionsApi } from '../../api/prescriptions';
import { ErrorRetry, LoadingBlock, EmptyState } from '../../components/common/States';
import { useToast } from '../../context/ToastContext';
import { getApiErrorMessage } from '../../utils/apiError';
import { t, pl, dateLocale } from '../../i18n';
import { genderLabel, relationshipLabel } from '../../utils/labels';

const d = (iso: string | null) =>
  iso ? new Date(iso.length === 10 ? `${iso}T00:00:00` : iso).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
const hm = (iso: string) => new Date(iso).toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' });

const personLine = (p: { age: number | null; gender: string | null; relationship: string | null; account_holder_name: string | null }) =>
  [
    p.age != null ? t('{0} years', p.age) : null,
    p.gender ? genderLabel(p.gender) : null,
    p.relationship ? t("{0} on {1}'s account", relationshipLabel(p.relationship), p.account_holder_name) : null,
  ]
    .filter(Boolean)
    .join(' · ');

/** Patient registry (Design D02): only people this doctor has seen, prescribed for, or who share now. */
export const DoctorPatientsPage: React.FC = () => {
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<'' | 'sharing' | 'seen'>('');
  const [rows, setRows] = useState<DoctorPatient[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    try {
      setRows(await registryApi.doctorPatients(q.trim(), filter));
      setError(null);
    } catch (err) {
      setError(getApiErrorMessage(err, t('Your patients could not be loaded.')));
    }
  };

  useEffect(() => {
    const id = window.setTimeout(load, 250); // search as you type, without a request per key
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, filter]);

  return (
    <main className="flex-1 max-w-4xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-5">
      <header>
        <h1 className="text-page-title text-slate-900">{t('Patients')}</h1>
        <p className="text-secondary text-slate-600">{t('People you have seen or prescribed for, and anyone sharing with you now. Records still need the patient\'s pass.')}</p>
      </header>
      <div className="flex flex-col sm:flex-row gap-3 sm:items-center">
        <label className="relative flex-1">
          <span className="sr-only">{t('Search name or phone')}</span>
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={t('Search name or phone')}
            className="w-full pl-9 pr-3 min-h-touch border border-slate-300 rounded-xl text-body bg-white"
          />
        </label>
        <div className="flex gap-1.5" role="radiogroup" aria-label={t('Show')}>
          {(
            [
              ['', t('All')],
              ['sharing', t('Sharing now')],
              ['seen', t('Seen before')],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key || 'all'}
              role="radio"
              aria-checked={filter === key}
              onClick={() => setFilter(key)}
              className={`px-3 min-h-[36px] rounded-full border text-label ${filter === key ? 'bg-medivault-primary text-white border-medivault-primary' : 'bg-white text-slate-700 border-slate-300'}`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {error ? (
        <ErrorRetry message={error} onRetry={load} />
      ) : rows === null ? (
        <LoadingBlock label={t('Loading patients…')} />
      ) : rows.length === 0 ? (
        <EmptyState title={q || filter ? t('No matching patients') : t('No patients yet')} description={t('Patients appear here after you see them or scan their pass.')} />
      ) : (
        <ul className="space-y-3">
          {rows.map((p) => (
            <li key={`${p.patient_id}-${p.family_member_id || 'self'}`}>
              <Link
                to={`/doctor/patients/${p.patient_id}${p.family_member_id ? `?fm=${p.family_member_id}` : ''}`}
                className="block bg-white rounded-card border border-slate-200 p-4 hover:border-teal-300"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-body font-semibold text-slate-900">{p.name}</p>
                    <p className="text-caption text-slate-600">{personLine(p) || '—'}</p>
                    <p className="text-caption text-slate-500">{p.phone}</p>
                  </div>
                  {p.sharing_now && p.sharing_until && (
                    <span className="inline-flex items-center gap-1 text-caption font-semibold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200">
                      <ShieldCheck className="w-3.5 h-3.5" /> {t('Sharing until {0}', hm(p.sharing_until))}
                    </span>
                  )}
                </div>
                <dl className="mt-2 grid grid-cols-2 sm:grid-cols-4 gap-2 text-caption">
                  <div>
                    <dt className="text-slate-500">{t('Last visit')}</dt>
                    <dd className="text-slate-900">{d(p.last_visit)}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">{t('Visits with you')}</dt>
                    <dd className="text-slate-900">{p.visits}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">{t('Your prescriptions')}</dt>
                    <dd className="text-slate-900">{p.prescriptions}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">{t('Next follow-up')}</dt>
                    <dd className="text-slate-900">{d(p.next_follow_up)}</dd>
                  </div>
                </dl>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
};

/** One person's history with this doctor: own visits and prescriptions (other records need a pass). */
export const DoctorPatientHistoryPage: React.FC = () => {
  const { patientId = '' } = useParams();
  const [params] = useSearchParams();
  const fm = params.get('fm');
  const { showToast } = useToast();
  const [h, setH] = useState<DoctorHistoryPayload | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    try {
      setH(await registryApi.doctorPatientHistory(patientId, fm));
      setError(null);
    } catch (err) {
      setError(getApiErrorMessage(err, t('This history could not be loaded.')));
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [patientId, fm]);

  const pdf = async (id: string) => {
    try {
      await prescriptionsApi.downloadPdf(id);
    } catch (err) {
      showToast(getApiErrorMessage(err, t('The PDF could not be opened.')), 'error');
    }
  };

  return (
    <main className="flex-1 max-w-3xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-5">
      <Link to="/doctor/patients" className="inline-flex items-center gap-1 text-label text-medivault-primaryDark hover:underline">
        <ArrowLeft className="w-4 h-4" /> {t('Patients')}
      </Link>
      {error ? (
        <ErrorRetry message={error} onRetry={load} />
      ) : !h ? (
        <LoadingBlock label={t('Loading history…')} />
      ) : (
        <>
          <header>
            <h1 className="text-page-title text-slate-900">{h.name}</h1>
            <p className="text-secondary text-slate-600">{personLine(h) || '—'} · {h.phone}</p>
          </header>
          {h.sharing_now && h.sharing_until ? (
            <p className="p-3 rounded-xl border border-emerald-200 bg-emerald-50 text-secondary text-emerald-900 flex items-start gap-2">
              <ShieldCheck className="w-4 h-4 mt-0.5 shrink-0" /> {t('Sharing with you until {0}. Their shared records are in the', hm(h.sharing_until))}{' '}
              <Link to="/doctor/chamber" className="underline">{t('Chamber')}</Link> {t('where you scanned the pass.')}
            </p>
          ) : (
            <p className="p-3 rounded-xl border border-slate-200 bg-slate-50 text-secondary text-slate-700 flex items-start gap-2">
              <Lock className="w-4 h-4 mt-0.5 shrink-0" /> {t('Only your own visits and prescriptions are shown. Their records, readings and medicines need a new QR pass.')}
            </p>
          )}
          <section className="bg-white rounded-card border border-slate-200 p-5">
            <h2 className="text-card-title text-slate-900 mb-2">{t('Your prescriptions ({0})', h.prescriptions.length)}</h2>
            {h.prescriptions.length === 0 ? (
              <p className="text-secondary text-slate-500">{t('None yet.')}</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {h.prescriptions.map((r) => (
                  <li key={r.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-secondary">
                      <span className="font-semibold text-slate-900">{d(r.date)}</span> {t('· {0} · {1} medicine{2}{3}{4}', r.diagnosis || t('No diagnosis recorded'), r.medicines, pl(r.medicines), r.follow_up_date ? t(' · follow-up {0}', d(r.follow_up_date)) : '', r.clinic ? ` · ${r.clinic}` : '')}
                    </span>
                    <button type="button" onClick={() => pdf(r.id)} className="inline-flex items-center gap-1 text-label text-medivault-primaryDark hover:underline">
                      <FileDown className="w-4 h-4" /> {t('PDF')}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section className="bg-white rounded-card border border-slate-200 p-5">
            <h2 className="text-card-title text-slate-900 mb-2">{t('Visits in your chamber ({0})', h.visits.length)}</h2>
            {h.visits.length === 0 ? (
              <p className="text-secondary text-slate-500">{t('No completed queue visits recorded.')}</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {h.visits.map((v, i) => (
                  <li key={i} className="py-2 text-secondary text-slate-800">
                    {t('{0} · {1} · token {2}', d(v.date), v.clinic, v.token)}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </main>
  );
};
