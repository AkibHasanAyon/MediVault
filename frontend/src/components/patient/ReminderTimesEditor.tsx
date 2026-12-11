import React, { useState } from 'react';
import { BellRing, BellOff, Plus, X } from 'lucide-react';
import { medicationsApi, Medication } from '../../api/medications';
import { useToast } from '../../context/ToastContext';
import { getApiErrorMessage } from '../../utils/apiError';
import { t } from '../../i18n';

const MAX_TIMES = 8;

const enabledTimes = (med: Medication) =>
  (med.reminders || [])
    .filter((r) => r.is_enabled)
    .map((r) => r.reminder_time.slice(0, 5))
    .sort();

/** Change or switch off reminder times of a confirmed medicine (design P21c). */
export const ReminderTimesEditor: React.FC<{ med: Medication; onSaved: (m: Medication) => void }> = ({ med, onSaved }) => {
  const { showToast } = useToast();
  const [editing, setEditing] = useState(false);
  const [times, setTimes] = useState<string[]>(() => enabledTimes(med));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const current = enabledTimes(med);

  const start = () => {
    setTimes(current.length ? current : ['08:00']);
    setError(null);
    setEditing(true);
  };

  const save = async (next: string[]) => {
    const cleaned = Array.from(new Set(next.filter(Boolean))).sort();
    setSaving(true);
    setError(null);
    try {
      const updated = await medicationsApi.setReminders(med.id, cleaned);
      onSaved(updated);
      setEditing(false);
      showToast(cleaned.length ? t('Reminders set for {0}', cleaned.join(', ')) : t('Reminders turned off for this medicine'));
    } catch (err) {
      setError(getApiErrorMessage(err, t('Reminder times could not be saved.')));
    } finally {
      setSaving(false);
    }
  };

  const duplicate = new Set(times).size !== times.length;

  return (
    <section className="bg-white rounded-card border border-slate-200 p-5 space-y-3" aria-labelledby="reminders-title">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="reminders-title" className="text-section text-slate-900 flex items-center gap-2">
          {current.length ? <BellRing className="w-5 h-5 text-medivault-primary" /> : <BellOff className="w-5 h-5 text-slate-500" />}
          {t('Reminder times')}
        </h2>
        {!editing && (
          <button type="button" onClick={start} className="px-4 min-h-touch rounded-xl border border-slate-300 text-label text-slate-800 hover:bg-slate-50">
            {current.length ? t('Change times') : t('Set reminders')}
          </button>
        )}
      </div>

      {!editing ? (
        <p className="text-body text-slate-700">
          {current.length
            ? t('You are reminded at {0} each day. The dose pattern {1} is from your prescription and does not change here.', current.join(', '), med.dosage_pattern)
            : t('Reminders are off. Doses are not tracked for adherence while reminders are off.')}
        </p>
      ) : (
        <div className="space-y-3">
          <p className="text-secondary text-slate-600">
            {t('Pick when you want to be reminded. This changes only the reminder times, not the prescribed dose ({0}).', med.dosage_pattern)}
          </p>
          <ul className="space-y-2">
            {times.map((time, i) => (
              <li key={i} className="flex items-center gap-2">
                <label className="sr-only" htmlFor={`rt-${i}`}>{t('Reminder {0}', i + 1)}</label>
                <input
                  id={`rt-${i}`}
                  type="time"
                  value={time}
                  onChange={(e) => setTimes((prev) => prev.map((x, j) => (j === i ? e.target.value : x)))}
                  className="px-3 min-h-touch border border-slate-300 rounded-xl text-body font-mono"
                />
                <button
                  type="button"
                  onClick={() => setTimes((prev) => prev.filter((_, j) => j !== i))}
                  className="p-2 min-h-touch min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-50 hover:text-rose-700"
                  aria-label={t('Remove reminder {0}', time)}
                >
                  <X className="w-4 h-4" />
                </button>
              </li>
            ))}
          </ul>
          {times.length < MAX_TIMES && (
            <button
              type="button"
              onClick={() => setTimes((prev) => [...prev, ''])}
              className="inline-flex items-center gap-1 text-label text-medivault-primaryDark hover:underline"
            >
              <Plus className="w-4 h-4" /> {t('Add a time')}
            </button>
          )}
          {duplicate && <p className="text-secondary text-amber-800">{t('The same time is listed twice; it will be saved once.')}</p>}
          {error && <p className="text-secondary text-rose-700" role="alert">{error}</p>}
          <div className="flex flex-wrap gap-2 justify-end">
            {current.length > 0 && (
              <button
                type="button"
                disabled={saving}
                onClick={() => save([])}
                className="mr-auto px-4 min-h-touch rounded-xl text-label text-rose-700 hover:bg-rose-50"
              >
                {t('Turn off reminders')}
              </button>
            )}
            <button type="button" disabled={saving} onClick={() => setEditing(false)} className="px-4 min-h-touch rounded-xl border border-slate-300 text-label text-slate-700 hover:bg-slate-50">
              {t('Cancel')}
            </button>
            <button
              type="button"
              disabled={saving || times.filter(Boolean).length === 0}
              onClick={() => save(times)}
              className="px-5 min-h-touch rounded-xl bg-medivault-primary text-white text-label hover:bg-medivault-primaryDark disabled:bg-medivault-disabled disabled:text-medivault-disabledText"
            >
              {saving ? t('Saving…') : t('Save times')}
            </button>
          </div>
        </div>
      )}
    </section>
  );
};
