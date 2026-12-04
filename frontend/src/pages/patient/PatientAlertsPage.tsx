import React, { useCallback, useEffect, useState } from 'react';
import { ShieldAlert, CheckCircle2, PhoneCall, Info } from 'lucide-react';
import { EmptyState, ErrorRetry, LoadingBlock } from '../../components/common/States';
import { vitalsApi, DangerAlert } from '../../api/vitals';
import { getApiErrorMessage } from '../../utils/apiError';
import { useToast } from '../../context/ToastContext';

const ALERT_LABEL: Record<string, string> = {
  HYPOGLYCEMIA: 'Low blood glucose',
  HYPERGLYCEMIA: 'Very high blood glucose',
  HYPERTENSIVE_CRISIS: 'Blood pressure crisis range',
};

/**
 * The thresholds the backend alert engine uses (apps/health_logs/alert_engine.py). Shown as
 * proposed values: the design (P31c) requires clinical approval before they are final.
 */
const THRESHOLDS = [
  { name: 'Low blood glucose (hypoglycaemia)', rule: 'Below 3.9 mmol/L' },
  { name: 'Very high blood glucose (hyperglycaemia)', rule: 'Above 16.0 mmol/L' },
  { name: 'Blood pressure crisis range', rule: 'Systolic above 180 or diastolic above 120 mmHg' },
];

type Filter = 'ALL' | 'OPEN' | 'SEEN';

/** Danger alert history and threshold definitions (Designs P31–P31c). */
export const PatientAlertsPage: React.FC = () => {
  const { showToast } = useToast();
  const [alerts, setAlerts] = useState<DangerAlert[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('ALL');
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setAlerts(await vitalsApi.listDangerAlerts());
      setError(null);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Your alerts could not be loaded.'));
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const acknowledge = async (id: string) => {
    setBusyId(id);
    try {
      await vitalsApi.acknowledgeDangerAlert(id);
      await load();
    } catch (err) {
      showToast(getApiErrorMessage(err, 'Could not save. Please try again.'), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const shown = (alerts || []).filter((a) => (filter === 'ALL' ? true : filter === 'OPEN' ? !a.is_acknowledged : a.is_acknowledged));
  const openCount = (alerts || []).filter((a) => !a.is_acknowledged).length;

  return (
    <main className="flex-1 max-w-4xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-page-title text-slate-900 flex items-center gap-2">
          <ShieldAlert className="w-6 h-6 text-rose-600" /> Danger alerts
        </h1>
        <a href="tel:999" className="flex items-center gap-2 px-4 min-h-touch rounded-xl bg-rose-600 text-white text-label hover:bg-rose-700">
          <PhoneCall className="w-4 h-4" /> Call 999
        </a>
      </div>
      <p className="text-secondary text-slate-600">
        MediVault raises an alert when a reading you log is in a dangerous range. Alerts do not notify a doctor and are not
        a diagnosis. If you feel severely unwell, call 999 or go to the nearest hospital — do not wait for the app.
      </p>

      <div role="tablist" aria-label="Filter alerts" className="flex gap-2">
        {(
          [
            ['ALL', 'All'],
            ['OPEN', `Not yet seen (${openCount})`],
            ['SEEN', 'Seen'],
          ] as Array<[Filter, string]>
        ).map(([key, label]) => (
          <button
            key={key}
            role="tab"
            aria-selected={filter === key}
            onClick={() => setFilter(key)}
            className={`px-4 min-h-touch rounded-xl border text-label ${
              filter === key ? 'bg-medivault-primary text-white border-medivault-primary' : 'bg-white text-slate-700 border-slate-200'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {error && <ErrorRetry message={error} onRetry={load} />}
      {alerts === null && !error ? (
        <LoadingBlock />
      ) : shown.length === 0 ? (
        <EmptyState
          icon={<CheckCircle2 className="w-5 h-5" />}
          title={filter === 'OPEN' ? 'No alerts waiting for you' : 'No danger alerts'}
          description="Alerts appear here when a logged reading falls in one of the ranges below."
        />
      ) : (
        <ul className="space-y-3">
          {shown.map((a) => (
            <li
              key={a.id}
              className={`rounded-card border p-4 ${a.is_acknowledged ? 'bg-white border-slate-200' : 'bg-rose-50 border-rose-200'}`}
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className={`text-card-title ${a.is_acknowledged ? 'text-slate-900' : 'text-rose-900'}`}>
                    {ALERT_LABEL[a.alert_type] || a.alert_type} · {a.trigger_value}
                  </p>
                  <p className="text-caption text-slate-500">
                    {new Date(a.created_at).toLocaleString()}
                    {a.family_member_name ? ` · ${a.family_member_name}` : ''} · {a.is_acknowledged
                      ? `Seen${a.acknowledged_at ? ` ${new Date(a.acknowledged_at).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}` : ''}${a.acknowledged_by_name ? ` by ${a.acknowledged_by_name}` : ''}`
                      : 'Not yet seen'}
                  </p>
                </div>
                {!a.is_acknowledged && (
                  <button
                    onClick={() => acknowledge(a.id)}
                    disabled={busyId === a.id}
                    className="px-4 min-h-touch rounded-xl border border-rose-300 bg-white text-rose-800 text-label hover:bg-rose-100 disabled:opacity-50"
                  >
                    {busyId === a.id ? 'Saving…' : 'I have seen this'}
                  </button>
                )}
              </div>
              <p className="mt-2 text-secondary text-slate-700">{a.instruction_text}</p>
            </li>
          ))}
        </ul>
      )}

      <section className="bg-white rounded-card border border-slate-200 p-4 sm:p-5">
        <h2 className="text-card-title text-slate-900 flex items-center gap-2">
          <Info className="w-5 h-5 text-medivault-info" /> When MediVault raises an alert
        </h2>
        <p className="text-caption text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2 py-1 inline-block mt-2">
          Proposed thresholds — require clinical approval
        </p>
        <dl className="mt-3 divide-y divide-slate-100">
          {THRESHOLDS.map((th) => (
            <div key={th.name} className="py-2 flex flex-wrap justify-between gap-2">
              <dt className="text-body text-slate-900">{th.name}</dt>
              <dd className="text-body font-semibold text-slate-900">{th.rule}</dd>
            </div>
          ))}
        </dl>
        <p className="text-caption text-slate-500 mt-2">
          Your doctor may set different targets for you. Follow their advice over these general ranges.
        </p>
      </section>
    </main>
  );
};
