import React, { useMemo, useState } from 'react';
import { QueueEntry, queueApi } from '../../api/queue';
import { AlertCircle, X } from 'lucide-react';
import { queueStateLabel } from '../../utils/queueLabels';
import { getApiErrorMessage } from '../../utils/apiError';
import { ConfirmDialog } from '../common/ConfirmDialog';
import { TokenMessageDialog, MESSAGE_LABEL } from './TokenMessageDialog';
import { t, msg, getLanguage, dateLocale } from '../../i18n';

interface LiveQueueBoardProps {
  entries: QueueEntry[];
  onRefresh: () => void;
}

type State = QueueEntry['state'];

interface Action {
  label: string;
  to: State;
  style: 'primary' | 'quiet' | 'danger';
  /** Consequential moves ask first (design S-QUEUE-01). */
  confirm?: string;
}

/** Buttons offered per state — mirrors the backend state machine (apps/appointments/services/queue_state.py). */
const ACTIONS: Record<State, Action[]> = {
  WAITING: [
    { label: msg('Call'), to: 'CALLED_IN', style: 'primary' },
    { label: msg('Skip'), to: 'SKIPPED', style: 'quiet', confirm: msg('Skip this patient for now? They can be returned to the queue later.') },
    { label: msg('No-show'), to: 'NO_SHOW', style: 'danger', confirm: msg('Mark this patient as not present? This counts towards today’s no-show rate.') },
  ],
  CALLED_IN: [
    { label: msg('In chamber'), to: 'IN_CHAMBER', style: 'primary' },
    { label: msg('Undo call'), to: 'WAITING', style: 'quiet' },
    { label: msg('Skip'), to: 'SKIPPED', style: 'quiet', confirm: msg('Skip this patient for now? They can be returned to the queue later.') },
    { label: msg('No-show'), to: 'NO_SHOW', style: 'danger', confirm: msg('Mark this patient as not present? This counts towards today’s no-show rate.') },
  ],
  IN_CHAMBER: [{ label: msg('Done'), to: 'DONE', style: 'primary', confirm: msg('Mark this consultation as finished? This cannot be undone.') }],
  SKIPPED: [
    { label: msg('Return to queue'), to: 'WAITING', style: 'primary' },
    { label: msg('No-show'), to: 'NO_SHOW', style: 'danger', confirm: msg('Mark this patient as not present?') },
  ],
  NO_SHOW: [{ label: msg('Return to queue'), to: 'WAITING', style: 'quiet', confirm: msg('The patient has arrived after all? They go back to waiting.') }],
  DONE: [],
};

const BTN: Record<Action['style'], string> = {
  primary: 'bg-medivault-primary text-white hover:bg-medivault-primaryDark',
  quiet: 'border border-slate-200 text-slate-700 hover:bg-slate-100',
  danger: 'border border-rose-200 text-rose-700 hover:bg-rose-50',
};

const STATE_BADGE: Record<State, string> = {
  WAITING: 'bg-slate-100 text-slate-700',
  CALLED_IN: 'bg-amber-100 text-amber-800',
  IN_CHAMBER: 'bg-teal-100 text-teal-800',
  DONE: 'bg-emerald-100 text-emerald-800',
  SKIPPED: 'bg-slate-100 text-slate-600',
  NO_SHOW: 'bg-rose-100 text-rose-800',
};

const hhmm = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' }) : null);

export const LiveQueueBoard: React.FC<LiveQueueBoardProps> = ({ entries, onRefresh }) => {
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [pending, setPending] = useState<{ entry: QueueEntry; action: Action } | null>(null);
  const [messageFor, setMessageFor] = useState<QueueEntry | null>(null);

  // Live position among the same doctor's waiting patients (the stored estimate goes stale).
  const positions = useMemo(() => {
    const map: Record<string, number> = {};
    const byDoctor: Record<string, QueueEntry[]> = {};
    entries
      .filter((e) => e.state === 'WAITING')
      .forEach((e) => (byDoctor[e.doctor] = [...(byDoctor[e.doctor] || []), e]));
    Object.values(byDoctor).forEach((list) =>
      list.sort((a, b) => a.token_number - b.token_number).forEach((e, i) => (map[e.id] = i + 1)),
    );
    return map;
  }, [entries]);

  const run = async (entry: QueueEntry, to: State) => {
    setError(null);
    setBusyId(entry.id);
    try {
      await queueApi.updateStatus(entry.id, to);
    } catch (err) {
      // The server refuses illegal queue moves (e.g. a second patient called in) with a reason.
      setError(`${entry.token_display}: ${getApiErrorMessage(err, t('Could not update this token. Please refresh and try again.'))}`);
    } finally {
      setBusyId(null);
      setPending(null);
    }
    onRefresh();
  };

  const onAction = (entry: QueueEntry, action: Action) => (action.confirm ? setPending({ entry, action }) : run(entry, action.to));

  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
      <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
        <div>
          <h3 className="text-base font-bold text-medivault-navy">{t('Today\'s Chamber Serial Board')}</h3>
          <p className="text-xs text-slate-500">{t('Live roster with sequential token dispatch')}</p>
        </div>
        <span className="text-xs font-bold text-teal-800 bg-teal-50 border border-teal-200 px-3 py-1 rounded-full">
          {t('{0} Total Patients', entries.length)}
        </span>
      </div>

      {error && (
        <div className="mx-6 mt-4 p-3 rounded-xl border border-rose-200 bg-rose-50 text-rose-800 text-xs flex items-start justify-between gap-2">
          <span className="flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </span>
          <button onClick={() => setError(null)} aria-label={t('Dismiss')} className="text-rose-500 hover:text-rose-700">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 text-slate-500 uppercase font-semibold border-b border-slate-200 text-[11px]">
            <tr>
              <th className="px-6 py-3">{t('Token')}</th>
              <th className="px-6 py-3">{t('Patient Name & Phone')}</th>
              <th className="px-6 py-3">{t('Doctor Chamber')}</th>
              <th className="px-6 py-3">{t('In line')}</th>
              <th className="px-6 py-3">{t('State')}</th>
              <th className="px-6 py-3 text-right">{t('Actions')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {entries.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-6 py-10 text-center text-slate-500">
                  {t('No serial tokens issued today. Use "Issue Serial Token" to register walk-ins.')}
                </td>
              </tr>
            ) : (
              entries.map((entry) => {
                const called = hhmm(entry.called_at);
                const finished = hhmm(entry.completed_at);
                return (
                  <tr key={entry.id} className={`hover:bg-slate-50/70 transition ${entry.state === 'IN_CHAMBER' ? 'bg-teal-50/30' : ''}`}>
                    <td className="px-6 py-4 font-mono font-extrabold text-sm text-medivault-navy">{entry.token_display}</td>
                    <td className="px-6 py-4">
                      <p className="font-bold text-slate-900">{entry.patient_name}</p>
                      <p className="text-[11px] text-slate-500">{entry.patient_phone}</p>
                      {entry.notification_status && MESSAGE_LABEL[entry.notification_status] && (
                        <button
                          type="button"
                          onClick={() => setMessageFor(entry)}
                          className={`text-[11px] underline ${MESSAGE_LABEL[entry.notification_status].cls}`}
                        >
                          {t(MESSAGE_LABEL[entry.notification_status].text)}
                        </button>
                      )}
                    </td>
                    <td className="px-6 py-4 text-slate-600">{entry.doctor_name}</td>
                    <td className="px-6 py-4 text-slate-600 font-medium">
                      {positions[entry.id] ? `#${positions[entry.id]}` : entry.state === 'CALLED_IN' ? t('Called') : '—'}
                    </td>
                    <td className="px-6 py-4">
                      <span className={`inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-bold ${STATE_BADGE[entry.state]}`}>
                        {queueStateLabel(entry.state, getLanguage())}
                      </span>
                      {(called || finished) && (
                        <span className="block text-[11px] text-slate-500 mt-1">
                          {called ? t('Called {0}', called) : ''}
                          {called && finished ? ' · ' : ''}
                          {finished ? t('Finished {0}', finished) : ''}
                        </span>
                      )}
                    </td>
                    <td className={`px-6 py-4 text-right ${busyId === entry.id ? 'opacity-50 pointer-events-none' : ''}`}>
                      <div className="flex flex-wrap justify-end gap-1">
                        {ACTIONS[entry.state].map((action) => (
                          <button
                            key={t(action.label)}
                            onClick={() => onAction(entry, action)}
                            className={`px-2.5 py-1.5 rounded-lg font-bold text-[11px] ${BTN[action.style]}`}
                          >
                            {t(action.label)}
                          </button>
                        ))}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      <TokenMessageDialog entry={messageFor} onClose={() => setMessageFor(null)} onChanged={onRefresh} />
      <ConfirmDialog
        isOpen={!!pending}
        title={pending ? `${t(pending.action.label)}: ${pending.entry.token_display}` : ''}
        confirmLabel={pending ? t(pending.action.label) : t('Confirm')}
        tone={pending?.action.style === 'danger' ? 'danger' : 'default'}
        busy={!!pending && busyId === pending.entry.id}
        onConfirm={() => pending && run(pending.entry, pending.action.to)}
        onCancel={() => setPending(null)}
      >
        <p>
          <strong>{pending?.entry.patient_name}</strong> — {pending?.action.confirm ? t(pending.action.confirm) : ''}
        </p>
      </ConfirmDialog>
    </div>
  );
};
