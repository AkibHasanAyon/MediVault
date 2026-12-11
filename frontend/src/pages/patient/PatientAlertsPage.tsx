import React, { useCallback, useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { ShieldAlert, CheckCircle2, PhoneCall, Info } from 'lucide-react';
import { EmptyState, ErrorRetry, LoadingBlock } from '../../components/common/States';
import { vitalsApi, DangerAlert } from '../../api/vitals';
import { getApiErrorMessage } from '../../utils/apiError';
import { useToast } from '../../context/ToastContext';
import { alertRangesApi, AlertRanges } from '../../api/alertRanges';
import { AlertRangesTable } from '../../components/patient/AlertRangesTable';
import { t, msg, dateLocale } from '../../i18n';

const ALERT_LABEL: Record<string, string> = {
  HYPOGLYCEMIA: msg('Low blood glucose'),
  HYPERGLYCEMIA: msg('Very high blood glucose'),
  HYPERTENSIVE_CRISIS: msg('Blood pressure crisis range'),
};

type Filter = 'ALL' | 'OPEN' | 'SEEN';

/** Danger alert history and threshold definitions (Designs P31–P31c). */
export const PatientAlertsPage: React.FC = () => {
  const { showToast } = useToast();
  const [alerts, setAlerts] = useState<DangerAlert[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('ALL');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [ranges, setRanges] = useState<AlertRanges | null>(null);

  useEffect(() => {
    alertRangesApi
      .mine()
      .then(setRanges)
      .catch(() => setRanges(null));
  }, []);

  // Opened from a "your doctor changed your ranges" notice: go straight to the ranges.
  const location = useLocation();
  useEffect(() => {
    if (ranges && location.hash === '#ranges') document.getElementById('ranges')?.scrollIntoView({ block: 'start' });
  }, [ranges, location.hash]);

  const load = useCallback(async () => {
    try {
      setAlerts(await vitalsApi.listDangerAlerts());
      setError(null);
    } catch (err) {
      setError(getApiErrorMessage(err, t('Your alerts could not be loaded.')));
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
      showToast(getApiErrorMessage(err, t('Could not save. Please try again.')), 'error');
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
          <ShieldAlert className="w-6 h-6 text-rose-600" /> {t('Danger alerts')}
        </h1>
        <a href="tel:999" className="flex items-center gap-2 px-4 min-h-touch rounded-xl bg-rose-600 text-white text-label hover:bg-rose-700">
          <PhoneCall className="w-4 h-4" /> {t('Call 999')}
        </a>
      </div>
      <p className="text-secondary text-slate-600">
        {t('MediVault raises an alert when a reading you log is in a dangerous range. Alerts do not notify a doctor and are not a diagnosis. If you feel severely unwell, call 999 or go to the nearest hospital — do not wait for the app.')}
      </p>

      <div role="tablist" aria-label={t('Filter alerts')} className="flex gap-2">
        {(
          [
            ['ALL', t('All')],
            ['OPEN', t('Not yet seen ({0})', openCount)],
            ['SEEN', t('Seen')],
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
          title={filter === 'OPEN' ? t('No alerts waiting for you') : t('No danger alerts')}
          description={t('Alerts appear here when a logged reading falls in one of the ranges below.')}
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
                    {t(ALERT_LABEL[a.alert_type] || a.alert_type)} · {a.trigger_value}
                  </p>
                  <p className="text-caption text-slate-500">
                    {new Date(a.created_at).toLocaleString(dateLocale())}
                    {a.family_member_name ? ` · ${a.family_member_name}` : ''} · {a.is_acknowledged
                      ? t('Seen{0}{1}', a.acknowledged_at ? ` ${new Date(a.acknowledged_at).toLocaleString(dateLocale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}` : '', a.acknowledged_by_name ? t(' by {0}', a.acknowledged_by_name) : '')
                      : t('Not yet seen')}
                  </p>
                </div>
                {!a.is_acknowledged && (
                  <button
                    onClick={() => acknowledge(a.id)}
                    disabled={busyId === a.id}
                    className="px-4 min-h-touch rounded-xl border border-rose-300 bg-white text-rose-800 text-label hover:bg-rose-100 disabled:opacity-50"
                  >
                    {busyId === a.id ? t('Saving…') : t('I have seen this')}
                  </button>
                )}
              </div>
              <p className="mt-2 text-secondary text-slate-700">{a.instruction_text}</p>
            </li>
          ))}
        </ul>
      )}

      <section id="ranges" className="bg-white rounded-card border border-slate-200 p-4 sm:p-5 space-y-3 scroll-mt-40" aria-labelledby="ranges-title">
        <h2 id="ranges-title" className="text-card-title text-slate-900 flex items-center gap-2">
          <Info className="w-5 h-5 text-medivault-info" /> {t('When MediVault warns you')}
        </h2>
        {!ranges ? (
          <p className="text-secondary text-slate-500">{t('Loading your ranges…')}</p>
        ) : (
          <>
            <p className="text-secondary text-slate-700">
              {ranges.is_custom ? (
                <>
                  <strong>{ranges.set_by_name || t('Your doctor')}</strong> {t('set personal ranges for you{0}.{1} Only a doctor can change them, during a visit.', ranges.set_at ? t(' on {0}', new Date(ranges.set_at).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short', year: 'numeric' })) : '', ranges.reason ? t(' Reason: “{0}”.', ranges.reason) : '')}
                </>
              ) : (
                <>{t('These are the general ranges. Your doctor can set personal ranges for you during a visit.')}</>
              )}
            </p>
            <AlertRangesTable ranges={ranges} />
            {!ranges.is_custom && (
              <p className="text-caption text-slate-500">
                {t('With the general ranges, blood pressure warnings are graded in steps (elevated, stage 1, stage 2) from 121/81 mmHg.')}
              </p>
            )}
            <p className="text-caption text-slate-500">
              {t('Warnings can be wrong if a reading was entered incorrectly. If you feel severely unwell, call 999 whatever the app shows.')}
            </p>
          </>
        )}
      </section>
    </main>
  );
};
