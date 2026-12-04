import React from 'react';
import { AlertRanges, RangeKey } from '../../api/alertRanges';

/** Glucose is always shown with one decimal (7.0, 16.0), as on meters and lab reports. */
const fmt = (n: number) => Number(n).toFixed(1);

/** The warning and emergency levels that apply to one person (patient view and doctor view). */
export const AlertRangesTable: React.FC<{ ranges: AlertRanges; customLabel?: string }> = ({ ranges, customLabel = 'set by your doctor' }) => {
  const v = ranges.values;
  const mark = (...keys: RangeKey[]) => keys.some((k) => ranges.custom_fields.includes(k));
  const rows: Array<{ name: string; warn: string; emergency: string; custom: boolean }> = [
    {
      name: 'Blood glucose, fasting',
      warn: `Under ${fmt(v.glucose_low)}, or ${fmt(v.glucose_fasting_high)} or higher (mmol/L)`,
      emergency: `Under ${fmt(v.glucose_danger_low)}, or over ${fmt(v.glucose_danger_high)} (mmol/L)`,
      custom: mark('glucose_low', 'glucose_fasting_high', 'glucose_danger_low', 'glucose_danger_high'),
    },
    {
      name: 'Blood glucose, after a meal or random',
      warn: `Under ${fmt(v.glucose_low)}, or ${fmt(v.glucose_after_meal_high)} or higher (mmol/L)`,
      emergency: `Under ${fmt(v.glucose_danger_low)}, or over ${fmt(v.glucose_danger_high)} (mmol/L)`,
      custom: mark('glucose_low', 'glucose_after_meal_high', 'glucose_danger_low', 'glucose_danger_high'),
    },
    {
      name: 'Blood pressure',
      warn: `${v.bp_systolic_high}/${v.bp_diastolic_high} or higher, or under ${v.bp_systolic_low}/${v.bp_diastolic_low} (mmHg)`,
      emergency: `Over ${v.bp_crisis_systolic} systolic or over ${v.bp_crisis_diastolic} diastolic (mmHg)`,
      custom: mark('bp_systolic_high', 'bp_diastolic_high', 'bp_systolic_low', 'bp_diastolic_low', 'bp_crisis_systolic', 'bp_crisis_diastolic'),
    },
  ];
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-secondary">
        <thead>
          <tr className="text-caption text-slate-500 border-b border-slate-200">
            <th className="py-2 pr-3 font-semibold">Reading</th>
            <th className="py-2 pr-3 font-semibold">Warning</th>
            <th className="py-2 font-semibold">Emergency alert</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((r) => (
            <tr key={r.name} className="align-top">
              <td className="py-2 pr-3 text-slate-900 font-semibold">
                {r.name}
                {r.custom && <span className="block text-caption font-normal text-medivault-primaryDark">{customLabel}</span>}
              </td>
              <td className="py-2 pr-3 text-slate-800">{r.warn}</td>
              <td className="py-2 text-rose-800">{r.emergency}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};
