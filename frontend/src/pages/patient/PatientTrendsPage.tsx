import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { ResponsiveContainer, LineChart, Line, XAxis, YAxis, Tooltip, CartesianGrid, ReferenceLine, Legend } from 'recharts';
import { vitalsApi } from '../../api/vitals';
import { alertRangesApi, AlertRanges } from '../../api/alertRanges';
import { useActiveProfile } from '../../context/ActiveProfileContext';
import { ErrorRetry, LoadingBlock, EmptyState } from '../../components/common/States';
import { getApiErrorMessage } from '../../utils/apiError';
import { t, pl, msg, dateLocale } from '../../i18n';

type Metric = 'GLUCOSE' | 'BP' | 'WEIGHT' | 'PULSE';
type Range = 7 | 30 | 90;

interface Reading {
  t: number; // epoch ms
  values: Record<string, number>;
  label: string; // value as shown in the list
  context: string;
  notes: string;
  source: string;
}

const METRICS: Array<{ key: Metric; label: string; unit: string }> = [
  { key: 'GLUCOSE', label: msg('Glucose'), unit: 'mmol/L' },
  { key: 'BP', label: msg('Blood pressure'), unit: 'mmHg' },
  { key: 'WEIGHT', label: msg('Weight'), unit: 'kg' },
  { key: 'PULSE', label: msg('Heart rate'), unit: 'bpm' },
];

const CONTEXT: Record<string, string> = { FASTING: msg('Fasting'), POST_MEAL: msg('After a meal'), BEDTIME: msg('Bedtime'), RANDOM: msg('Random') };
const GAP_MS = 36 * 60 * 60 * 1000; // readings further apart than this are not joined by a line
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const day = (ms: number) => new Date(ms).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short' });
const clock = (ms: number) => new Date(ms).toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' });

/** Insert a null point inside long gaps so the line breaks there instead of drawing a made-up slope. */
const withGaps = (rows: Reading[], keys: string[]) => {
  const out: Array<Record<string, number | null>> = [];
  rows.forEach((r, i) => {
    if (i > 0 && r.t - rows[i - 1].t > GAP_MS) {
      out.push({ t: rows[i - 1].t + (r.t - rows[i - 1].t) / 2, ...Object.fromEntries(keys.map((k) => [k, null])) });
    }
    out.push({ t: r.t, ...r.values });
  });
  return out;
};

/** Trends (Designs P28–P28d): date range, metric, gaps shown as gaps, and every reading listed with its source. */
export const PatientTrendsPage: React.FC = () => {
  const { activeMember } = useActiveProfile();
  const [metric, setMetric] = useState<Metric>('GLUCOSE');
  const [range, setRange] = useState<Range>(30);
  const [rows, setRows] = useState<Reading[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ranges, setRanges] = useState<AlertRanges | null>(null);

  useEffect(() => {
    alertRangesApi.mine().then(setRanges).catch(() => setRanges(null));
  }, []);

  const window_ = useMemo(() => {
    const end = new Date();
    const start = new Date();
    start.setDate(end.getDate() - (range - 1));
    start.setHours(0, 0, 0, 0);
    // One tick per day (7), per week (30) or per fortnight (90), at local midnight: no duplicate labels.
    const step = range === 7 ? 1 : range === 30 ? 7 : 14;
    const ticks: number[] = [];
    for (let d = new Date(start); d <= end; d.setDate(d.getDate() + step)) ticks.push(d.getTime());
    return { start, end, startIso: iso(start), endIso: iso(end), ticks };
  }, [range]);

  const load = async () => {
    setRows(null);
    setError(null);
    const { startIso, endIso } = window_;
    try {
      let out: Reading[] = [];
      if (metric === 'GLUCOSE') {
        const logs = await vitalsApi.getRange('glucose', startIso, endIso);
        out = logs.map((g) => ({
          t: Date.parse(g.recorded_at),
          values: { value: Number(g.glucose_value_mmol) },
          label: t('{0} mmol/L', Number(g.glucose_value_mmol).toFixed(1)),
          context: t(CONTEXT[g.reading_type] || g.reading_type || 'Context not recorded'),
          notes: g.notes || '',
          source: t('Entered manually'),
        }));
      } else if (metric === 'BP') {
        const logs = await vitalsApi.getRange('blood-pressure', startIso, endIso);
        out = logs.map((b) => ({
          t: Date.parse(b.recorded_at),
          values: { systolic: b.systolic_mmHg, diastolic: b.diastolic_mmHg },
          label: t('{0}/{1} mmHg{2}', b.systolic_mmHg, b.diastolic_mmHg, b.pulse_bpm ? t(' · {0} bpm', b.pulse_bpm) : ''),
          context: '',
          notes: b.notes || '',
          source: t('Entered manually'),
        }));
      } else if (metric === 'WEIGHT') {
        const logs = await vitalsApi.getRange('weight', startIso, endIso);
        out = logs.map((w) => ({
          t: Date.parse(w.recorded_at),
          values: { value: Number(w.weight_kg) },
          label: t('{0} kg{1}', Number(w.weight_kg).toFixed(1), w.bmi ? t(' · BMI {0}', w.bmi) : ''),
          context: '',
          notes: w.notes || '',
          source: t('Entered manually'),
        }));
      } else {
        const [hr, bp] = await Promise.all([
          vitalsApi.getRange('pulse', startIso, endIso),
          vitalsApi.getRange('blood-pressure', startIso, endIso),
        ]);
        out = [
          ...hr.map((p) => ({
            t: Date.parse(p.recorded_at),
            values: { value: p.pulse_bpm },
            label: t('{0} bpm', p.pulse_bpm),
            context: p.at_rest === true ? t('Resting') : p.at_rest === false ? t('After activity') : t('Resting status not recorded'),
            notes: p.notes || '',
            source: t('Heart-rate entry'),
          })),
          ...bp
            .filter((b): b is typeof b & { pulse_bpm: number } => !!b.pulse_bpm)
            .map((b) => ({
              t: Date.parse(b.recorded_at),
              values: { value: b.pulse_bpm },
              label: t('{0} bpm', b.pulse_bpm),
              context: t('Resting status not recorded'),
              notes: b.notes || '',
              source: t('With a BP reading'),
            })),
        ];
      }
      setRows(out.filter((r) => Number.isFinite(r.t)).sort((a, b) => a.t - b.t));
    } catch (err) {
      setError(getApiErrorMessage(err, t('Readings could not be loaded.')));
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [metric, range]);

  const m = METRICS.find((x) => x.key === metric)!;
  const keys = metric === 'BP' ? ['systolic', 'diastolic'] : ['value'];
  const data = rows ? withGaps(rows, keys) : [];
  const v = ranges?.values;
  const refLines =
    metric === 'GLUCOSE' && v
      ? [
          { y: v.glucose_low, label: t('Low warning {0}', v.glucose_low.toFixed(1)) },
          { y: v.glucose_fasting_high, label: t('Fasting high {0}', v.glucose_fasting_high.toFixed(1)) },
        ]
      : metric === 'BP' && v
      ? [
          { y: v.bp_systolic_high, label: t('Systolic high {0}', v.bp_systolic_high) },
          { y: v.bp_diastolic_high, label: t('Diastolic high {0}', v.bp_diastolic_high) },
        ]
      : [];
  const missingContext = rows?.filter((r) => /not recorded/.test(r.context)).length || 0;

  return (
    <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-5">
      <Link to="/patient" className="inline-flex items-center gap-1 text-label text-medivault-primaryDark hover:underline">
        <ArrowLeft className="w-4 h-4" /> {t('Home')}
      </Link>
      <header>
        <h1 className="text-page-title text-slate-900">{t('Trends')}</h1>
        <p className="text-secondary text-slate-600">{t('{0} readings over time. Days without a reading are left as gaps.', activeMember ? t("{0}'s", activeMember.full_name) : t('Your'))}</p>
      </header>

      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={t('Reading')}>
          {METRICS.map((x) => (
            <button
              key={x.key}
              role="radio"
              aria-checked={metric === x.key}
              onClick={() => setMetric(x.key)}
              className={`px-3 min-h-[36px] rounded-full border text-label ${metric === x.key ? 'bg-medivault-primary text-white border-medivault-primary' : 'bg-white text-slate-700 border-slate-300'}`}
            >
              {t(x.label)}
            </button>
          ))}
        </div>
        <div className="flex gap-1.5" role="radiogroup" aria-label={t('Date range')}>
          {([7, 30, 90] as Range[]).map((r) => (
            <button
              key={r}
              role="radio"
              aria-checked={range === r}
              onClick={() => setRange(r)}
              className={`px-3 min-h-[36px] rounded-full border text-label ${range === r ? 'bg-slate-800 text-white border-slate-800' : 'bg-white text-slate-700 border-slate-300'}`}
            >
              {t('{0} days', r)}
            </button>
          ))}
        </div>
      </div>

      {error ? (
        <ErrorRetry message={error} onRetry={load} />
      ) : rows === null ? (
        <LoadingBlock label={t('Loading readings…')} />
      ) : rows.length === 0 ? (
        <EmptyState title={t('No {0} readings in the last {1} days', t(m.label).toLowerCase(), range)} description={t('Log a reading from Home and it will appear here.')} />
      ) : (
        <>
          <section className="bg-white rounded-card border border-slate-200 p-4" aria-label={t('{0} chart', t(m.label))}>
            <h2 className="text-card-title text-slate-900 mb-2">
              {t(m.label)} <span className="text-caption text-slate-500 font-normal">({m.unit})</span>
            </h2>
            {/* overflow-hidden: the chart's hidden tooltip box must not widen the page on phones */}
            <div className="h-72 overflow-hidden">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={data} margin={{ top: 8, right: 16, bottom: 4, left: -8 }}>
                  <CartesianGrid stroke="#E2EAF0" strokeDasharray="3 3" />
                  <XAxis
                    dataKey="t"
                    type="number"
                    scale="time"
                    domain={[window_.start.getTime(), window_.end.getTime()]}
                    ticks={window_.ticks}
                    tickFormatter={day}
                    tick={{ fontSize: 11 }}
                  />
                  <YAxis tick={{ fontSize: 11 }} domain={['auto', 'auto']} />
                  <Tooltip
                    labelFormatter={(ms) => `${day(Number(ms))} ${clock(Number(ms))}`}
                    formatter={(val, name) => [val, name === 'value' ? t(m.label) : name === 'systolic' ? t('Systolic') : t('Diastolic')]}
                  />
                  {metric === 'BP' && <Legend formatter={(n) => (n === 'systolic' ? 'Systolic' : 'Diastolic')} />}
                  {refLines.map((r) => (
                    <ReferenceLine key={r.label} y={r.y} stroke="#B7791F" strokeDasharray="4 4" label={{ value: r.label, position: 'insideTopRight', fontSize: 10, fill: '#7a5310' }} />
                  ))}
                  {keys.map((k, i) => (
                    <Line key={k} type="linear" dataKey={k} stroke={i === 0 ? '#087E8B' : '#16324F'} strokeWidth={2} dot={{ r: 3 }} connectNulls={false} isAnimationActive={false} />
                  ))}
                </LineChart>
              </ResponsiveContainer>
            </div>
            <p className="text-caption text-slate-500 mt-2">
              {t('{0} reading{1} · {2} – {3} · gaps mean no reading (not filled in){4}', rows.length, pl(rows.length), day(window_.start.getTime()), day(window_.end.getTime()), refLines.length ? t(' · dashed lines: {0}', ranges?.is_custom ? t('ranges your doctor set') : t('general warning levels')) : '')}
            </p>
            {missingContext > 0 && (
              <p className="text-caption text-amber-800 mt-1">{missingContext === 1 ? t('1 reading has no resting status recorded.') : t('{0} readings have no resting status recorded.', missingContext)}</p>
            )}
          </section>

          <section className="bg-white rounded-card border border-slate-200 p-4" aria-labelledby="readings-h">
            <h2 id="readings-h" className="text-card-title text-slate-900 mb-2">{t('Individual readings')}</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-secondary">
                <thead>
                  <tr className="text-caption text-slate-500 border-b border-slate-200">
                    <th className="py-2 pr-3 font-semibold">{t('When')}</th>
                    <th className="py-2 pr-3 font-semibold">{t('Reading')}</th>
                    <th className="py-2 pr-3 font-semibold">{t('Context & notes')}</th>
                    <th className="py-2 font-semibold">{t('Source')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {[...rows].reverse().map((r, i) => (
                    <tr key={`${r.t}-${i}`} className="align-top">
                      <td className="py-2 pr-3 whitespace-nowrap text-slate-800">
                        {day(r.t)} · {clock(r.t)}
                      </td>
                      <td className="py-2 pr-3 font-semibold text-slate-900 whitespace-nowrap">{r.label}</td>
                      <td className="py-2 pr-3 text-slate-700">{[r.context, r.notes].filter(Boolean).join(' · ') || '—'}</td>
                      <td className="py-2 text-slate-600 whitespace-nowrap">{r.source}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </main>
  );
};
