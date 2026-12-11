import React, { useState } from 'react';
import { Package } from 'lucide-react';
import { medicationsApi, Medication } from '../../api/medications';
import { useToast } from '../../context/ToastContext';
import { getApiErrorMessage } from '../../utils/apiError';
import { t, pl, dateLocale } from '../../i18n';

const date = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short', year: 'numeric' });

/**
 * Medicine supply (T10.28): unknown until the patient says how many doses they have; then each dose
 * marked taken counts down and a refill reminder comes a few days before it runs out.
 */
export const SupplyEditor: React.FC<{ med: Medication; onSaved: (m: Medication) => void }> = ({ med, onSaved }) => {
  const { showToast } = useToast();
  const [mode, setMode] = useState<'view' | 'set' | 'add'>('view');
  const [count, setCount] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (change: { doses_on_hand?: number | null; add_doses?: number }, done: string) => {
    setSaving(true);
    setError(null);
    try {
      const updated = await medicationsApi.setSupply(med.id, change);
      onSaved(updated);
      setMode('view');
      setCount('');
      showToast(done);
    } catch (err) {
      setError(getApiErrorMessage(err, t('The supply could not be saved.')));
    } finally {
      setSaving(false);
    }
  };

  const n = Number(count);
  const valid = count.trim() !== '' && Number.isInteger(n) && (mode === 'add' ? n >= 1 && n <= 1000 : n >= 0 && n <= 2000);

  return (
    <section className="bg-white rounded-card border border-slate-200 p-5 space-y-3" aria-labelledby="supply-h">
      <h2 id="supply-h" className="text-section text-slate-900 flex items-center gap-2">
        <Package className="w-5 h-5 text-medivault-primary" /> {t('Supply')}
      </h2>
      {med.supply_tracked ? (
        <p className={`text-body ${med.refill_alert ? 'text-amber-900 font-semibold' : 'text-slate-800'}`}>
          {t('{0} doses left{1}{2}.{3}', med.refill_remaining_doses, med.refill_days_remaining != null ? t(' — about {0} day{1}', med.refill_days_remaining, pl(med.refill_days_remaining)) : '', med.refill_runs_out_on ? t(', runs out around {0}', date(med.refill_runs_out_on)) : '', med.refill_alert ? t(' Refill soon.') : '')}
          <span className="block text-caption font-normal text-slate-500">
            {t('Counts down each time you mark a dose taken{0}.', med.supply_updated_at ? t(' · last set {0}', new Date(med.supply_updated_at).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short' })) : '')}
          </span>
        </p>
      ) : (
        <p className="text-body text-slate-700">
          {t('Not tracked yet. Enter how many doses you have and MediVault will remind you a few days before they run out.')}
        </p>
      )}

      {mode === 'view' ? (
        <div className="flex flex-wrap gap-2">
          {med.supply_tracked && (
            <button type="button" onClick={() => setMode('add')} className="px-4 min-h-touch rounded-xl bg-medivault-primary text-white text-label hover:bg-medivault-primaryDark">
              {t('I got a refill')}
            </button>
          )}
          <button type="button" onClick={() => setMode('set')} className="px-4 min-h-touch rounded-xl border border-slate-300 text-label text-slate-800 hover:bg-slate-50">
            {med.supply_tracked ? t('Correct the count') : t('Set my supply')}
          </button>
          {med.supply_tracked && (
            <button
              type="button"
              disabled={saving}
              onClick={() => submit({ doses_on_hand: null }, t('Supply tracking turned off.'))}
              className="px-4 min-h-touch rounded-xl text-label text-slate-600 hover:bg-slate-50"
            >
              {t('Stop tracking')}
            </button>
          )}
        </div>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!valid) return;
            if (mode === 'add') submit({ add_doses: n }, `Added ${n} doses.`);
            else submit({ doses_on_hand: n }, t('Supply set to {0} doses.', n));
          }}
          className="flex flex-wrap items-end gap-2"
        >
          <label className="block">
            <span className="text-caption text-slate-600">{mode === 'add' ? t('Doses you bought (tablets, capsules…)') : t('Doses you have now')}</span>
            <input
              type="number"
              inputMode="numeric"
              min={mode === 'add' ? 1 : 0}
              max={mode === 'add' ? 1000 : 2000}
              value={count}
              onChange={(e) => setCount(e.target.value)}
              autoFocus
              className="w-40 px-3 min-h-touch border border-slate-300 rounded-xl text-body"
            />
          </label>
          <button type="submit" disabled={!valid || saving} className="px-4 min-h-touch rounded-xl bg-medivault-primary text-white text-label disabled:bg-medivault-disabled disabled:text-medivault-disabledText">
            {saving ? t('Saving…') : t('Save')}
          </button>
          <button type="button" onClick={() => setMode('view')} className="px-4 min-h-touch rounded-xl border border-slate-300 text-label text-slate-700">
            {t('Cancel')}
          </button>
        </form>
      )}
      {error && <p className="text-secondary text-rose-700" role="alert">{error}</p>}
      <p className="text-caption text-slate-500">{t('A supply reminder is not a prescription renewal.')}</p>
    </section>
  );
};
