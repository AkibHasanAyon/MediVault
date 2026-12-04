import React, { useEffect, useState } from 'react';
import { ShieldAlert } from 'lucide-react';
import { alertRangesApi, AlertRanges, RangeKey } from '../../api/alertRanges';
import { AlertRangesTable } from '../patient/AlertRangesTable';
import { ErrorRetry, LoadingBlock } from '../common/States';
import { ConfirmDialog } from '../common/ConfirmDialog';
import { useToast } from '../../context/ToastContext';
import { getApiErrorMessage } from '../../utils/apiError';

const GROUPS: Array<{ title: string; keys: RangeKey[] }> = [
  { title: 'Blood glucose (mmol/L)', keys: ['glucose_low', 'glucose_fasting_high', 'glucose_after_meal_high', 'glucose_danger_low', 'glucose_danger_high'] },
  {
    title: 'Blood pressure (mmHg)',
    keys: ['bp_systolic_high', 'bp_diastolic_high', 'bp_systolic_low', 'bp_diastolic_low', 'bp_crisis_systolic', 'bp_crisis_diastolic'],
  },
];

type Form = Partial<Record<RangeKey, string>>;

/** Glucose (mmol/L) always with one decimal; mmHg as whole numbers. */
const show = (n: number, unit: string) => (unit === 'mmol/L' ? Number(n).toFixed(1) : String(n));

const toForm = (r: AlertRanges): Form =>
  Object.fromEntries(
    r.custom_fields.map((k) => [k, k.startsWith('glucose') ? Number(r.values[k]).toFixed(1) : String(r.values[k])]),
  ) as Form;

/**
 * Personal alert ranges for the patient in this consultation (product decision: universal by
 * default; the doctor may change them for their patient only during the visit). Emergency levels
 * can only be made more sensitive; the server enforces the limits and records who, when and why.
 */
export const AlertRangesEditor: React.FC<{ patientId: string; patientName: string }> = ({ patientId, patientName }) => {
  const { showToast } = useToast();
  const [ranges, setRanges] = useState<AlertRanges | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [form, setForm] = useState<Form>({});
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [saving, setSaving] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);

  const load = async () => {
    setLoadError(null);
    try {
      const r = await alertRangesApi.forPatient(patientId);
      setRanges(r);
      setForm(toForm(r));
      setReason('');
    } catch (err) {
      setLoadError(getApiErrorMessage(err, 'Alert ranges could not be loaded. The consultation may have ended.'));
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [patientId]);

  if (loadError) return <ErrorRetry message={loadError} onRetry={load} />;
  if (!ranges) return <LoadingBlock label="Loading alert ranges…" />;

  const meta = Object.fromEntries(ranges.fields.map((f) => [f.key, f]));

  const save = async () => {
    setSaving(true);
    setErrors({});
    try {
      const values = Object.fromEntries(
        ranges.fields.map((f) => [f.key, form[f.key] && form[f.key]!.trim() !== '' ? Number(form[f.key]) : null]),
      ) as Partial<Record<RangeKey, number | null>>;
      const r = await alertRangesApi.save(patientId, values, reason.trim());
      setRanges(r);
      setForm(toForm(r));
      setReason('');
      showToast(r.is_custom ? `Personal ranges saved for ${patientName}. They apply to new readings.` : 'General ranges restored.');
    } catch (err: any) {
      const e = err?.response?.data?.errors;
      if (e && typeof e === 'object') setErrors(e);
      else showToast(getApiErrorMessage(err, 'The ranges could not be saved.'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const reset = async () => {
    setSaving(true);
    try {
      const r = await alertRangesApi.reset(patientId);
      setRanges(r);
      setForm({});
      setConfirmReset(false);
      showToast('General ranges restored.');
    } catch (err) {
      showToast(getApiErrorMessage(err, 'Could not restore the general ranges.'), 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <h3 className="text-card-title text-slate-900">Ranges in use for {patientName}</h3>
        <p className="text-secondary text-slate-600">
          {ranges.is_custom
            ? `Personal ranges set by ${ranges.set_by_name || 'a doctor'}${ranges.reason ? ` — “${ranges.reason}”` : ''}.`
            : 'General ranges (everyone starts with these).'}
        </p>
        <AlertRangesTable ranges={ranges} customLabel="personal" />
      </div>

      <div className="rounded-xl border border-slate-200 p-4 space-y-4">
        <div>
          <h3 className="text-card-title text-slate-900">Set personal ranges</h3>
          <p className="text-caption text-slate-600">
            Leave a field empty to keep the general value (shown in grey). Changes apply to new readings and the patient is told who
            changed them and why.
          </p>
        </div>
        {GROUPS.map((g) => (
          <fieldset key={g.title} className="space-y-2">
            <legend className="text-label text-slate-800">{g.title}</legend>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {g.keys.map((k) => {
                const f = meta[k];
                return (
                  <label key={k} className="block">
                    <span className={`text-caption ${f.emergency ? 'text-rose-800 font-semibold' : 'text-slate-600'}`}>{f.label}</span>
                    <input
                      type="number"
                      inputMode="decimal"
                      step={f.unit === 'mmol/L' ? 0.1 : 1}
                      min={f.min}
                      max={f.max}
                      value={form[k] ?? ''}
                      placeholder={`General: ${show(ranges.defaults[k], f.unit)}`}
                      onChange={(e) => setForm({ ...form, [k]: e.target.value })}
                      aria-invalid={errors[k] ? true : undefined}
                      className={`w-full px-3 min-h-touch border rounded-xl text-body bg-white ${errors[k] ? 'border-rose-400' : 'border-slate-300'}`}
                    />
                    <span className="block text-caption text-slate-500">
                      {f.emergency ? 'Can only be made more sensitive: ' : 'Allowed: '}
                      {show(f.min, f.unit)}–{show(f.max, f.unit)} {f.unit}
                    </span>
                    {errors[k] && <span className="block text-caption text-rose-700">{errors[k].join(' ')}</span>}
                  </label>
                );
              })}
            </div>
          </fieldset>
        ))}
        <label className="block">
          <span className="text-caption text-slate-600">Reason (the patient sees this)</span>
          <textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={2}
            placeholder="e.g. Elderly, on insulin: avoid lows; fasting target up to 7.0"
            className={`w-full px-3 py-2 border rounded-xl text-body ${errors.reason ? 'border-rose-400' : 'border-slate-300'}`}
          />
          {errors.reason && <span className="block text-caption text-rose-700">{errors.reason.join(' ')}</span>}
        </label>
        <p className="text-caption text-slate-600 flex items-start gap-1">
          <ShieldAlert className="w-4 h-4 shrink-0 text-amber-600" /> You are responsible for these ranges. Emergency alerts can never be made less
          sensitive than the general levels.
        </p>
        <div className="flex flex-wrap gap-2 justify-end">
          {ranges.is_custom && (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              disabled={saving}
              className="mr-auto px-4 min-h-touch rounded-xl text-label text-rose-700 hover:bg-rose-50"
            >
              Use general ranges
            </button>
          )}
          <button
            type="button"
            onClick={save}
            disabled={saving}
            className="px-5 min-h-touch rounded-xl bg-medivault-primary text-white text-label hover:bg-medivault-primaryDark disabled:bg-medivault-disabled disabled:text-medivault-disabledText"
          >
            {saving ? 'Saving…' : 'Save personal ranges'}
          </button>
        </div>
      </div>

      <ConfirmDialog
        isOpen={confirmReset}
        title="Use the general ranges?"
        confirmLabel="Use general ranges"
        cancelLabel="Keep personal ranges"
        busy={saving}
        onConfirm={reset}
        onCancel={() => setConfirmReset(false)}
      >
        <p>{patientName}'s personal ranges are switched off and the general ranges apply to new readings. The patient is notified.</p>
      </ConfirmDialog>
    </div>
  );
};
