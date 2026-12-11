import React, { useEffect, useMemo, useState } from 'react';
import { Search, CheckCircle2 } from 'lucide-react';
import { registryApi, ClinicAppointment, ClinicPatient } from '../../api/registry';
import { queueApi } from '../../api/queue';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { ConfirmDialog } from '../../components/common/ConfirmDialog';
import { ErrorRetry, LoadingBlock, EmptyState } from '../../components/common/States';
import { getApiErrorMessage } from '../../utils/apiError';
import { t, msg, dateLocale } from '../../i18n';
import { relationshipLabel, relationshipTitle } from '../../utils/labels';

const todayIso = () => {
  const n = new Date();
  return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`;
};
const d = (iso: string | null) => (iso ? new Date(`${iso}T00:00:00`).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short', year: 'numeric' }) : '—');

type Stage = 'NOT_CHECKED_IN' | 'IN_QUEUE' | 'SEEN' | 'CLOSED';
const stageOf = (a: ClinicAppointment): Stage => {
  if (a.status === 'CANCELLED' || a.status === 'NO_SHOW') return 'CLOSED';
  if (a.status === 'COMPLETED' || a.token?.state === 'DONE') return 'SEEN';
  if (a.token) return 'IN_QUEUE';
  return 'NOT_CHECKED_IN';
};
const STAGE: Record<Stage, { label: string; cls: string }> = {
  NOT_CHECKED_IN: { label: msg('Not checked in'), cls: 'bg-amber-50 text-amber-900 border-amber-200' },
  IN_QUEUE: { label: msg('In queue'), cls: 'bg-teal-50 text-teal-900 border-teal-200' },
  SEEN: { label: msg('Seen'), cls: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  CLOSED: { label: msg('Cancelled / no-show'), cls: 'bg-slate-100 text-slate-700 border-slate-200' },
};

/** Appointments at this clinic (Design A02): search, status filter, one-step check-in. */
export const AssistantAppointmentsPage: React.FC = () => {
  const { user } = useAuth();
  const { showToast } = useToast();
  const [date, setDate] = useState(todayIso());
  const [rows, setRows] = useState<ClinicAppointment[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [stage, setStage] = useState<'ALL' | Stage>('ALL');
  const [checking, setChecking] = useState<ClinicAppointment | null>(null);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    setRows(null);
    try {
      setRows(await registryApi.clinicAppointments(date));
      setError(null);
    } catch (err) {
      setError(getApiErrorMessage(err, t('Appointments could not be loaded.')));
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [date]);

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (rows || []).filter(
      (a) =>
        (stage === 'ALL' || stageOf(a) === stage) &&
        (!needle || `${a.name} ${a.account_holder_name || ''} ${a.phone} ${a.token?.display || ''} ${a.doctor_name}`.toLowerCase().includes(needle)),
    );
  }, [rows, q, stage]);

  const checkIn = async () => {
    if (!checking) return;
    setBusy(true);
    try {
      const res = await queueApi.assignToken({
        patient_phone: checking.phone,
        doctor_id: checking.doctor_id,
        clinic_id: user?.clinic_id,
        appointment_id: checking.id,
        ...(checking.family_member_id ? { family_member_id: checking.family_member_id } : {}),
      });
      showToast(t('{0} checked in — token {1}, position {2}.', checking.name, res.data.token_display, res.position_in_queue));
      setChecking(null);
      load();
    } catch (err) {
      showToast(getApiErrorMessage(err, t('Check-in failed.')), 'error');
    } finally {
      setBusy(false);
    }
  };

  const isToday = date === todayIso();
  const counts = (rows || []).reduce<Record<string, number>>((acc, a) => ({ ...acc, [stageOf(a)]: (acc[stageOf(a)] || 0) + 1 }), {});

  return (
    <main className="flex-1 max-w-4xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-page-title text-slate-900">{t('Appointments')}</h1>
          <p className="text-secondary text-slate-600">{t('{0} · bookings and check-in', user?.clinic_name || t('Your clinic'))}</p>
        </div>
        <label className="block">
          <span className="text-caption text-slate-600">{t('Date')}</span>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value || todayIso())} className="block px-3 min-h-touch border border-slate-300 rounded-xl text-body bg-white" />
        </label>
      </header>
      <div className="flex flex-col sm:flex-row gap-3 sm:items-center">
        <label className="relative flex-1">
          <span className="sr-only">{t('Search name, phone or token')}</span>
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Search name, phone or token')} className="w-full pl-9 pr-3 min-h-touch border border-slate-300 rounded-xl text-body bg-white" />
        </label>
        <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={t('Status')}>
          {(['ALL', 'NOT_CHECKED_IN', 'IN_QUEUE', 'SEEN'] as const).map((k) => (
            <button
              key={k}
              role="radio"
              aria-checked={stage === k}
              onClick={() => setStage(k)}
              className={`px-3 min-h-[36px] rounded-full border text-label ${stage === k ? 'bg-medivault-primary text-white border-medivault-primary' : 'bg-white text-slate-700 border-slate-300'}`}
            >
              {k === 'ALL' ? t('All ({0})', rows?.length ?? 0) : `${t(STAGE[k].label)} (${counts[k] || 0})`}
            </button>
          ))}
        </div>
      </div>

      {error ? (
        <ErrorRetry message={error} onRetry={load} />
      ) : rows === null ? (
        <LoadingBlock label={t('Loading appointments…')} />
      ) : shown.length === 0 ? (
        <EmptyState title={rows.length ? t('No appointments match') : t('No appointments on {0}', d(date))} description={t('Walk-ins are registered from the queue desk.')} />
      ) : (
        <ul className="space-y-3">
          {shown.map((a) => {
            const st = stageOf(a);
            return (
              <li key={a.id} className="bg-white rounded-card border border-slate-200 p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-body font-semibold text-slate-900">
                      {a.name}
                      {a.relationship && <span className="text-caption font-normal text-slate-500"> {t('· {0} on {1}\'s account', relationshipLabel(a.relationship), a.account_holder_name)}</span>}
                    </p>
                    <p className="text-caption text-slate-600">
                      {a.slot_time || t('Any time')} · {a.doctor_name} · {a.phone}
                    </p>
                  </div>
                  <span className={`text-caption font-semibold px-2 py-0.5 rounded-full border ${STAGE[st].cls}`}>
                    {t(STAGE[st].label)}
                    {a.token ? ` · ${a.token.display}` : ''}
                  </span>
                </div>
                {st === 'NOT_CHECKED_IN' && isToday && (
                  <button
                    type="button"
                    onClick={() => setChecking(a)}
                    className="mt-3 inline-flex items-center gap-1.5 px-4 min-h-touch rounded-xl bg-medivault-primary text-white text-label hover:bg-medivault-primaryDark"
                  >
                    <CheckCircle2 className="w-4 h-4" /> {t('Check in & issue token')}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <ConfirmDialog
        isOpen={!!checking}
        title={t('Check in this patient?')}
        confirmLabel={t('Check in')}
        busy={busy}
        onConfirm={checkIn}
        onCancel={() => setChecking(null)}
      >
        <p>
          {t('Confirm in person:')} <strong>{checking?.name}</strong>
          {t('{0}, booked with {1}{2}. A token is issued for the doctor\'s queue.', checking?.relationship ? t(' ({0} on {1}\'s account)', relationshipLabel(checking.relationship), checking.account_holder_name) : '', checking?.doctor_name, checking?.slot_time ? t(' at {0}', checking.slot_time) : '')}
        </p>
      </ConfirmDialog>
    </main>
  );
};

/** People who visited or booked at this clinic (Design A03 "Patients"): queue information only. */
export const AssistantPatientsPage: React.FC = () => {
  const { user } = useAuth();
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<ClinicPatient[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    try {
      setRows(await registryApi.clinicPatients(q.trim()));
      setError(null);
    } catch (err) {
      setError(getApiErrorMessage(err, t('Patients could not be loaded.')));
    }
  };

  useEffect(() => {
    const id = window.setTimeout(load, 250);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  return (
    <main className="flex-1 max-w-4xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-5">
      <header>
        <h1 className="text-page-title text-slate-900">{t('Patients')}</h1>
        <p className="text-secondary text-slate-600">{t('People who have had a token or booking at {0}. No health records are shown here.', user?.clinic_name || t('this clinic'))}</p>
      </header>
      <label className="relative block">
        <span className="sr-only">{t('Search name or phone')}</span>
        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Search name or phone (at least 4 digits)')} className="w-full pl-9 pr-3 min-h-touch border border-slate-300 rounded-xl text-body bg-white" />
      </label>
      {error ? (
        <ErrorRetry message={error} onRetry={load} />
      ) : rows === null ? (
        <LoadingBlock label={t('Loading patients…')} />
      ) : rows.length === 0 ? (
        <EmptyState title={q ? t('No matching patients') : t('No patients yet')} description={t('Patients appear here after their first token or booking.')} />
      ) : (
        <div className="bg-white rounded-card border border-slate-200 overflow-x-auto">
          <table className="w-full text-left text-secondary">
            <thead>
              <tr className="text-caption text-slate-500 border-b border-slate-200">
                <th className="py-2 px-4 font-semibold">{t('Name')}</th>
                <th className="py-2 px-4 font-semibold">{t('Phone')}</th>
                <th className="py-2 px-4 font-semibold">{t('Last visit')}</th>
                <th className="py-2 px-4 font-semibold">{t('Visits')}</th>
                <th className="py-2 px-4 font-semibold">{t('Next booking')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((p) => (
                <tr key={`${p.patient_id}-${p.family_member_id || 'self'}`} className="align-top">
                  <td className="py-2 px-4">
                    <span className="font-semibold text-slate-900">{p.name}</span>
                    {p.relationship && <span className="block text-caption text-slate-500">{t('{0} on {1}\'s account', relationshipTitle(p.relationship), p.account_holder_name)}</span>}
                  </td>
                  <td className="py-2 px-4 whitespace-nowrap text-slate-700">{p.phone}</td>
                  <td className="py-2 px-4 whitespace-nowrap text-slate-700">{d(p.last_visit)}</td>
                  <td className="py-2 px-4 text-slate-700">{p.visits}</td>
                  <td className="py-2 px-4 whitespace-nowrap text-slate-700">{d(p.next_appointment)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
};
