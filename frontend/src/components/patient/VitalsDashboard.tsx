import React, { useState, useEffect } from 'react';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Legend,
  ReferenceLine,
} from 'recharts';
import type { TooltipProps } from 'recharts';
import {
  Activity,
  Plus,
  Heart,
  Scale,
  Layers,
  AlertTriangle,
  CheckCircle2,
  ShieldAlert,
  PhoneCall,
  Info,
} from 'lucide-react';
import { vitalsApi, VitalsSummary, GlucoseLog, BloodPressureLog, WeightLog } from '../../api/vitals';
import { Modal } from '../common/Modal';
import { Link } from 'react-router-dom';

/** "YYYY-MM-DDTHH:mm" in local time, for <input type="datetime-local">. */
const toLocalInput = (d: Date) => {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

const COMMON_SYMPTOMS = [msg('Dizziness'), msg('Headache'), msg('Fatigue'), msg('Chest pain'), msg('Shortness of breath'), msg('Blurred vision'), msg('Nausea'), msg('Excessive thirst')];
import { getApiErrorMessage } from '../../utils/apiError';

const ALERT_LABEL: Record<string, string> = {
  HYPOGLYCEMIA: msg('Low blood glucose'),
  HYPERGLYCEMIA: msg('Very high blood glucose'),
  HYPERTENSIVE_CRISIS: msg('Blood pressure crisis range'),
};
import {
  assessGlucose,
  assessBloodPressure,
  ClinicalAssessment,
} from '../../utils/clinicalVitals';
import { alertRangesApi, AlertRanges } from '../../api/alertRanges';
import { t, pl, msg, dateLocale } from '../../i18n';

interface VitalsDashboardProps {
  summary: VitalsSummary | null;
  onRefresh: () => void;
}

interface TrendPoint {
  id: string;
  date: string;
  time?: string;
  fullDate: string;
  rawTimestamp: number;
  glucose?: number;
  glucoseContext?: string;
  systolic?: number;
  diastolic?: number;
  pulse?: number;
  weight?: number;
}

const GLUCOSE_CONTEXT_LABEL: Record<string, string> = {
  FASTING: msg('Fasting'),
  POST_MEAL: msg('2 h after meal'),
  BEDTIME: msg('Bedtime'),
  RANDOM: msg('Random'),
};

const CustomTooltip = ({ active, payload, label }: TooltipProps<number, string>) => {
  if (!active || !payload || !payload.length) return null;
  const point = payload[0]?.payload as TrendPoint;

  return (
    <div className="bg-slate-900/95 backdrop-blur-xs text-white p-3 rounded-xl shadow-xl border border-slate-700 text-xs min-w-[190px] space-y-1.5">
      <div className="font-bold border-b border-slate-700/80 pb-1 flex items-center justify-between text-slate-300">
        <span>{point?.fullDate || label}</span>
        {point?.time && <span className="text-[11px] text-slate-400 font-normal">{point.time}</span>}
      </div>

      {point?.glucose !== undefined && (
        <div className="flex items-center justify-between text-teal-300">
          <span className="flex items-center space-x-1.5">
            <span className="w-2 h-2 rounded-full bg-teal-400" />
            <span>{t('Glucose{0}:', point.glucoseContext ? ` (${point.glucoseContext})` : '')}</span>
          </span>
          <span className="font-mono font-bold">{t('{0} mmol/L', point.glucose)}</span>
        </div>
      )}

      {point?.systolic !== undefined && (
        <div className="flex items-center justify-between text-rose-300">
          <span className="flex items-center space-x-1.5">
            <span className="w-2 h-2 rounded-full bg-rose-400" />
            <span>{t('Blood Pressure:')}</span>
          </span>
          <span className="font-mono font-bold">
            {t('{0}/{1} mmHg', point.systolic, point.diastolic ?? '--')}
          </span>
        </div>
      )}

      {point?.pulse !== undefined && (
        <div className="flex items-center justify-between text-pink-300">
          <span className="flex items-center space-x-1.5">
            <span className="w-2 h-2 rounded-full bg-pink-400" />
            <span>{t('Pulse:')}</span>
          </span>
          <span className="font-mono font-bold">{t('{0} bpm', point.pulse)}</span>
        </div>
      )}

      {point?.weight !== undefined && (
        <div className="flex items-center justify-between text-sky-300">
          <span className="flex items-center space-x-1.5">
            <span className="w-2 h-2 rounded-full bg-sky-400" />
            <span>{t('Weight:')}</span>
          </span>
          <span className="font-mono font-bold">{t('{0} kg', point.weight)}</span>
        </div>
      )}
    </div>
  );
};

export const VitalsDashboard: React.FC<VitalsDashboardProps> = ({ summary, onRefresh }) => {
  const [isModalOpen, setIsModalOpen] = useState(false);
  // Personal ranges a doctor set during a visit; null = general ranges (or not loaded yet).
  const [ranges, setRanges] = useState<AlertRanges | null>(null);
  useEffect(() => {
    alertRangesApi
      .mine()
      .then(setRanges)
      .catch(() => setRanges(null));
  }, []);
  const [vitalType, setVitalType] = useState<'GLUCOSE' | 'BP' | 'WEIGHT' | 'PULSE' | 'SYMPTOM'>('GLUCOSE');
  const [activeChartTab, setActiveChartTab] = useState<'ALL' | 'GLUCOSE' | 'BP' | 'WEIGHT'>('ALL');
  const [trendData, setTrendData] = useState<TrendPoint[]>([]);

  // Post-submission safety alert dialog state
  const [postSubmitAlert, setPostSubmitAlert] = useState<{
    type: 'GLUCOSE' | 'BP';
    readingLabel: string;
    assessment: ClinicalAssessment;
  } | null>(null);

  // Form states
  const [glucoseVal, setGlucoseVal] = useState('');
  const [context, setContext] = useState('FASTING');
  const [systolic, setSystolic] = useState('');
  const [diastolic, setDiastolic] = useState('');
  const [pulse, setPulse] = useState('');
  const [weightKg, setWeightKg] = useState('');
  const [heightCm, setHeightCm] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  // T10.32: when the reading was taken, notes, symptoms, and visible save errors.
  const [recordedAt, setRecordedAt] = useState(() => toLocalInput(new Date()));
  const [glucoseNotes, setGlucoseNotes] = useState('');
  // Notes for BP, weight and heart rate; heart rate as its own entry (T10.32).
  const [otherNotes, setOtherNotes] = useState('');
  const [heartRate, setHeartRate] = useState('');
  const [atRest, setAtRest] = useState<'' | 'yes' | 'no'>('');
  const [symptomTags, setSymptomTags] = useState<string[]>([]);
  const [symptomOther, setSymptomOther] = useState('');
  const [severity, setSeverity] = useState<'MILD' | 'MODERATE' | 'SEVERE'>('MILD');
  const [symptomNotes, setSymptomNotes] = useState('');
  const [submitError, setSubmitError] = useState<string | null>(null);

  const openLog = (type: 'GLUCOSE' | 'BP' | 'WEIGHT' | 'PULSE' | 'SYMPTOM') => {
    setVitalType(type);
    setOtherNotes('');
    setRecordedAt(toLocalInput(new Date()));
    setSubmitError(null);
    setIsModalOpen(true);
  };

  // Evaluate latest vitals for KPI status indicators
  const latestGlucoseVal = summary?.glucose?.latest?.glucose_value_mmol;
  const latestGlucoseCtx = summary?.glucose?.latest?.reading_type || 'FASTING';
  const latestGlucoseAssess =
    latestGlucoseVal !== undefined && latestGlucoseVal !== null
      ? assessGlucose(Number(latestGlucoseVal), latestGlucoseCtx, ranges)
      : null;

  const latestSys = summary?.blood_pressure?.latest?.systolic_mmHg;
  const latestDia = summary?.blood_pressure?.latest?.diastolic_mmHg;
  const [ackBusyId, setAckBusyId] = useState<string | null>(null);
  const [ackError, setAckError] = useState<string | null>(null);
  const [acknowledgedIds, setAcknowledgedIds] = useState<string[]>([]);
  const activeAlerts = (summary?.active_danger_alerts || []).filter((a) => !acknowledgedIds.includes(a.id));

  const handleAcknowledge = async (alertId: string) => {
    setAckBusyId(alertId);
    setAckError(null);
    try {
      await vitalsApi.acknowledgeDangerAlert(alertId);
      setAcknowledgedIds((ids) => [...ids, alertId]);
      onRefresh();
    } catch (err) {
      setAckError(getApiErrorMessage(err, t('Could not save. Please try again.')));
    } finally {
      setAckBusyId(null);
    }
  };

  const latestPulse = summary?.blood_pressure?.latest?.pulse_bpm;
  const latestBpAssess =
    latestSys !== undefined && latestDia !== undefined && latestSys !== null && latestDia !== null
      ? assessBloodPressure(Number(latestSys), Number(latestDia), latestPulse, ranges)
      : null;

  // Live real-time evaluations while typing in modal
  const liveGlucoseAssessment =
    vitalType === 'GLUCOSE' && glucoseVal && !isNaN(parseFloat(glucoseVal))
      ? assessGlucose(parseFloat(glucoseVal), context, ranges)
      : null;

  const liveBpAssessment =
    vitalType === 'BP' &&
    systolic &&
    diastolic &&
    !isNaN(parseInt(systolic, 10)) &&
    !isNaN(parseInt(diastolic, 10))
      ? assessBloodPressure(
          parseInt(systolic, 10),
          parseInt(diastolic, 10),
          pulse && !isNaN(parseInt(pulse, 10)) ? parseInt(pulse, 10) : undefined,
          ranges
        )
      : null;

  // Fetch real logs to render chronological trend
  const fetchTrendData = async () => {
    try {
      const [glucoseRes, bpRes, weightRes] = await Promise.all([
        vitalsApi.getGlucoseLogs(20).catch(() => [] as GlucoseLog[]),
        vitalsApi.getBPLogs(20).catch(() => [] as BloodPressureLog[]),
        vitalsApi.getWeightLogs(20).catch(() => [] as WeightLog[]),
      ]);

      const timelineMap = new Map<string, TrendPoint>();

      (glucoseRes || []).forEach((g) => {
        const dt = new Date(g.recorded_at);
        const dateKey = dt.toISOString().slice(0, 16);
        const dateLabel = dt.toLocaleDateString(dateLocale(), { month: 'numeric', day: 'numeric' });
        const timeLabel = dt.toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' });

        const existing = timelineMap.get(dateKey) || {
          id: dateKey,
          date: dateLabel,
          time: timeLabel,
          fullDate: dt.toLocaleDateString(dateLocale(), { month: 'short', day: 'numeric', year: 'numeric' }),
          rawTimestamp: dt.getTime(),
        };
        existing.glucose = typeof g.glucose_value_mmol === 'number' ? g.glucose_value_mmol : parseFloat(String(g.glucose_value_mmol));
        existing.glucoseContext = t(GLUCOSE_CONTEXT_LABEL[g.reading_type] || g.reading_type);
        timelineMap.set(dateKey, existing);
      });

      (bpRes || []).forEach((b) => {
        const dt = new Date(b.recorded_at);
        const dateKey = dt.toISOString().slice(0, 16);
        const dateLabel = dt.toLocaleDateString(dateLocale(), { month: 'numeric', day: 'numeric' });
        const timeLabel = dt.toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' });

        const existing = timelineMap.get(dateKey) || {
          id: dateKey,
          date: dateLabel,
          time: timeLabel,
          fullDate: dt.toLocaleDateString(dateLocale(), { month: 'short', day: 'numeric', year: 'numeric' }),
          rawTimestamp: dt.getTime(),
        };
        existing.systolic = b.systolic_mmHg;
        existing.diastolic = b.diastolic_mmHg;
        existing.pulse = b.pulse_bpm ?? undefined;
        timelineMap.set(dateKey, existing);
      });

      (weightRes || []).forEach((w) => {
        const dt = new Date(w.recorded_at);
        const dateKey = dt.toISOString().slice(0, 16);
        const dateLabel = dt.toLocaleDateString(dateLocale(), { month: 'numeric', day: 'numeric' });
        const timeLabel = dt.toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' });

        const existing = timelineMap.get(dateKey) || {
          id: dateKey,
          date: dateLabel,
          time: timeLabel,
          fullDate: dt.toLocaleDateString(dateLocale(), { month: 'short', day: 'numeric', year: 'numeric' }),
          rawTimestamp: dt.getTime(),
        };
        existing.weight = typeof w.weight_kg === 'number' ? w.weight_kg : parseFloat(String(w.weight_kg));
        timelineMap.set(dateKey, existing);
      });

      const points = Array.from(timelineMap.values()).sort((a, b) => a.rawTimestamp - b.rawTimestamp);

      setTrendData(points);
    } catch {
      setTrendData([]);
    }
  };

  useEffect(() => {
    fetchTrendData();
  }, [summary]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    const takenAt = new Date(recordedAt);
    if (Number.isNaN(takenAt.getTime())) {
      setSubmitError(t('Enter when this reading was taken.'));
      return;
    }
    const recorded_at = takenAt.toISOString();
    // A reading entered later than it was taken: the guidance shown must say so.
    const isBackdated = Date.now() - takenAt.getTime() > 60 * 60 * 1000;
    const takenLabel = isBackdated ? t(' — taken {0}', takenAt.toLocaleString(dateLocale(), { dateStyle: 'medium', timeStyle: 'short' })) : '';
    setIsSubmitting(true);
    try {
      let triggeredAlert: {
        type: 'GLUCOSE' | 'BP';
        readingLabel: string;
        assessment: ClinicalAssessment;
      } | null = null;

      if (vitalType === 'GLUCOSE') {
        const val = parseFloat(glucoseVal);
        const localAssess = assessGlucose(val, context, ranges);
        const res = await vitalsApi.logGlucose({
          glucose_value: val,
          unit: 'mmol',
          context,
          notes: glucoseNotes.trim(),
          recorded_at,
        });

        const isOut = res?.is_out_of_range ?? localAssess?.isOutOfRange;
        if (isOut && localAssess) {
          triggeredAlert = {
            type: 'GLUCOSE',
            readingLabel: t('{0} mmol/L ({1}){2}', val, t(GLUCOSE_CONTEXT_LABEL[context] || context), takenLabel),
            assessment: {
              ...localAssess,
              warningTitle: res?.clinical_assessment?.warning_title || localAssess.warningTitle,
              warningMessage: res?.warning_message || localAssess.warningMessage,
              recommendation: res?.recommendation || localAssess.recommendation,
              isEmergency: res?.clinical_assessment?.is_emergency ?? localAssess.isEmergency,
            },
          };
        }
      } else if (vitalType === 'BP') {
        const sys = parseInt(systolic, 10);
        const dia = parseInt(diastolic, 10);
        const pls = pulse ? parseInt(pulse, 10) : undefined;
        const localAssess = assessBloodPressure(sys, dia, pls, ranges);
        const res = await vitalsApi.logBP({
          systolic_mmHg: sys,
          diastolic_mmHg: dia,
          pulse_bpm: pls,
          recorded_at,
          notes: otherNotes.trim(),
        });

        const isOut = res?.is_out_of_range ?? localAssess?.isOutOfRange;
        if (isOut && localAssess) {
          triggeredAlert = {
            type: 'BP',
            readingLabel: `${sys}/${dia} mmHg${pls ? ` (${pls} bpm)` : ''}${takenLabel}`,
            assessment: {
              ...localAssess,
              warningTitle: res?.clinical_assessment?.warning_title || localAssess.warningTitle,
              warningMessage: res?.warning_message || localAssess.warningMessage,
              recommendation: res?.recommendation || localAssess.recommendation,
              isEmergency: res?.clinical_assessment?.is_emergency ?? localAssess.isEmergency,
            },
          };
        }
      } else if (vitalType === 'WEIGHT') {
        await vitalsApi.logWeight({
          weight_kg: parseFloat(weightKg),
          height_cm: heightCm ? parseFloat(heightCm) : undefined,
          recorded_at,
          notes: otherNotes.trim(),
        });
      } else if (vitalType === 'PULSE') {
        const bpm = parseInt(heartRate, 10);
        if (!Number.isFinite(bpm) || bpm < 25 || bpm > 250) {
          setSubmitError(t('Enter a heart rate between 25 and 250 beats per minute.'));
          return;
        }
        await vitalsApi.logPulse({
          pulse_bpm: bpm,
          at_rest: atRest === '' ? null : atRest === 'yes',
          notes: otherNotes.trim(),
          recorded_at,
        });
      } else if (vitalType === 'SYMPTOM') {
        const tags = [...symptomTags, ...symptomOther.split(',').map((x) => x.trim())].filter(Boolean);
        if (tags.length === 0) {
          setSubmitError(t('Choose or type at least one symptom.'));
          return;
        }
        await vitalsApi.logSymptom({ symptom_tags: tags.join(', '), severity, notes: symptomNotes.trim(), recorded_at });
      }

      setIsModalOpen(false);
      setGlucoseVal('');
      setSystolic('');
      setDiastolic('');
      setPulse('');
      setWeightKg('');
      setHeightCm('');
      setGlucoseNotes('');
      setOtherNotes('');
      setHeartRate('');
      setAtRest('');
      setSymptomTags([]);
      setSymptomOther('');
      setSeverity('MILD');
      setSymptomNotes('');
      onRefresh();
      fetchTrendData();

      if (triggeredAlert) {
        setPostSubmitAlert(triggeredAlert);
      }
    } catch (err) {
      setSubmitError(getApiErrorMessage(err, t('This reading could not be saved. Please check the values and try again.')));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-6">
      {/* Top Header */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="text-lg font-bold text-medivault-navy flex items-center space-x-2">
            <Activity className="w-5 h-5 text-medivault-primary" />
            <span>{t('Health Vitals & Trends')}</span>
          </h2>
          <p className="text-xs text-slate-500">{t('90-day physiological monitoring (mmol/L & mmHg)')}</p>
          <Link to="/patient/trends" className="text-xs font-semibold text-medivault-primaryDark hover:underline">
            {t('See trends and every reading →')}
          </Link>
          {ranges?.is_custom && (
            <p className="text-xs text-medivault-primaryDark mt-0.5">
              {t('Warnings use the ranges {0} set for you.', ranges.set_by_name || t('your doctor'))}{' '}
              <Link to="/patient/alerts" className="underline">{t('See ranges')}</Link>
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => openLog('GLUCOSE')}
            className="flex items-center space-x-1.5 px-3 py-1.5 bg-teal-50 text-medivault-primary border border-teal-200 rounded-lg text-xs font-semibold hover:bg-teal-100 transition"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{t('Log Glucose')}</span>
          </button>
          <button
            onClick={() => openLog('BP')}
            className="flex items-center space-x-1.5 px-3 py-1.5 bg-rose-50 text-rose-600 border border-rose-200 rounded-lg text-xs font-semibold hover:bg-rose-100 transition"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{t('Log BP')}</span>
          </button>
          <button
            onClick={() => openLog('WEIGHT')}
            className="flex items-center space-x-1.5 px-3 py-1.5 bg-slate-50 text-slate-700 border border-slate-200 rounded-lg text-xs font-semibold hover:bg-slate-100 transition"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{t('Log Weight')}</span>
          </button>
          <button
            onClick={() => openLog('PULSE')}
            className="flex items-center space-x-1.5 px-3 py-1.5 bg-slate-50 text-slate-700 border border-slate-200 rounded-lg text-xs font-semibold hover:bg-slate-100 transition"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{t('Log Heart Rate')}</span>
          </button>
          <button
            onClick={() => openLog('SYMPTOM')}
            className="flex items-center space-x-1.5 px-3 py-1.5 bg-amber-50 text-amber-800 border border-amber-200 rounded-lg text-xs font-semibold hover:bg-amber-100 transition"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{t('Log Symptoms')}</span>
          </button>
        </div>
      </div>

      {/* Unacknowledged danger alerts: each shows what triggered it and when, and is acknowledged
          explicitly (POST /danger-alerts/{id}/acknowledge/) so old instructions don't linger. */}
      {activeAlerts.length > 0 ? (
        <div className="mb-6 p-4 rounded-xl bg-red-50 border border-red-200 text-red-900">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start space-x-3">
              <ShieldAlert className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
              <h4 className="text-xs font-bold uppercase tracking-wider text-red-800">
                {t('Danger alert{0} to review ({1})', pl(activeAlerts.length), summary?.unacknowledged_danger_alerts_count ?? activeAlerts.length)}
              </h4>
            </div>
            <a
              href="tel:999"
              className="shrink-0 flex items-center space-x-1.5 px-3 py-1.5 bg-red-600 text-white rounded-lg text-xs font-bold hover:bg-red-700 shadow-sm"
            >
              <PhoneCall className="w-3.5 h-3.5" />
              <span>{t('Call 999')}</span>
            </a>
          </div>
          <p className="text-[11px] text-red-700 mt-1 ml-8">
            {t('If you feel severely unwell now, call 999 or go to the nearest hospital. Do not wait for the app.')}
          </p>
          <ul className="mt-3 space-y-2">
            {activeAlerts.map((alert) => (
              <li key={alert.id} className="p-3 rounded-lg bg-white/80 border border-red-100">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="text-xs">
                    <p className="font-bold text-red-900">
                      {t(ALERT_LABEL[alert.alert_type] || alert.alert_type)} • {alert.trigger_value}
                      {alert.family_member_name ? ` • ${alert.family_member_name}` : ''}
                    </p>
                    <p className="text-[11px] text-red-700">{t('Recorded {0}', new Date(alert.created_at).toLocaleString(dateLocale()))}</p>
                    <p className="text-red-800 mt-1 leading-relaxed">{alert.instruction_text}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleAcknowledge(alert.id)}
                    disabled={ackBusyId === alert.id}
                    className="shrink-0 px-3 py-1.5 rounded-lg border border-red-300 bg-white text-red-800 text-xs font-bold hover:bg-red-100 disabled:opacity-50"
                  >
                    {ackBusyId === alert.id ? t('Saving…') : t('I have seen this')}
                  </button>
                </div>
              </li>
            ))}
          </ul>
          {ackError && <p className="mt-2 text-xs text-red-800 font-semibold">{ackError}</p>}
          <Link to="/patient/alerts" className="inline-block mt-2 text-xs font-semibold text-red-800 underline">
            {t('See all alerts and thresholds')}
          </Link>
        </div>
      ) : null}

      {/* Vital KPI Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
        {/* Glucose Card */}
        <div className={`rounded-xl p-4 border transition ${
          latestGlucoseAssess?.isOutOfRange
            ? latestGlucoseAssess.severity === 'CRITICAL'
              ? 'bg-red-50/70 border-red-200'
              : 'bg-amber-50/40 border-amber-200/80'
            : 'bg-slate-50 border-slate-100'
        }`}>
          <div className="flex items-center justify-between text-slate-500 text-xs font-medium mb-1">
            <span>{t('Blood Glucose')}</span>
            <div className="flex items-center space-x-1.5">
              {summary?.glucose?.latest && (
                <span className="text-[11px] bg-slate-200/80 text-slate-700 px-2 py-0.5 rounded-full font-medium">
                  {t(GLUCOSE_CONTEXT_LABEL[summary.glucose.latest.reading_type] || summary.glucose.latest.reading_type)}
                </span>
              )}
              {latestGlucoseAssess && (
                <span
                  className={`text-[11px] px-2 py-0.5 rounded-full font-bold ${
                    !latestGlucoseAssess.isOutOfRange
                      ? 'bg-emerald-100 text-emerald-800'
                      : latestGlucoseAssess.severity === 'CRITICAL'
                      ? 'bg-red-100 text-red-800 animate-pulse'
                      : latestGlucoseAssess.severity === 'HIGH'
                      ? 'bg-rose-100 text-rose-800'
                      : 'bg-amber-100 text-amber-800'
                  }`}
                >
                  {!latestGlucoseAssess.isOutOfRange
                    ? t('Normal')
                    : latestGlucoseAssess.severity === 'CRITICAL'
                    ? t('Critical')
                    : latestGlucoseAssess.severity === 'HIGH'
                    ? t('High')
                    : t('Elevated')}
                </span>
              )}
            </div>
          </div>
          <div className="flex items-baseline space-x-2">
            <span className="text-3xl font-extrabold text-slate-900">
              {summary?.glucose?.latest?.glucose_value_mmol ?? '--'}
            </span>
            <span className="text-xs text-slate-500 font-semibold">mmol/L</span>
          </div>
          <p className="text-[11px] text-slate-500 mt-2">
            {t('90-Day Avg:')}{' '}
            <strong className="text-slate-700">
              {summary?.glucose?.avg_90_days ? t('{0} mmol/L', summary.glucose.avg_90_days) : t('No logs')}
            </strong>
          </p>

          {/* Out-of-range Warning Notice */}
          {latestGlucoseAssess?.isOutOfRange && (
            <div className="mt-2.5 text-[11px] bg-white/90 rounded-lg p-2.5 border border-amber-300/80 text-amber-950 shadow-xs">
              <div className="font-bold flex items-center space-x-1.5">
                <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                <span>{latestGlucoseAssess.warningTitle}</span>
              </div>
              <p className="mt-1 text-slate-600 text-[11px] leading-snug">
                {latestGlucoseAssess.recommendation}
              </p>
              <p className="mt-1 text-slate-500 text-[11px]">{t('General guidance — follow your doctor’s plan.')}</p>
            </div>
          )}
        </div>

        {/* BP Card */}
        <div className={`rounded-xl p-4 border transition ${
          latestBpAssess?.isOutOfRange
            ? latestBpAssess.severity === 'CRITICAL'
              ? 'bg-red-50/70 border-red-200'
              : 'bg-rose-50/40 border-rose-200/80'
            : 'bg-slate-50 border-slate-100'
        }`}>
          <div className="flex items-center justify-between text-slate-500 text-xs font-medium mb-1">
            <span className="flex items-center space-x-1">
              <Heart className="w-3.5 h-3.5 text-rose-500" />
              <span>{t('Blood Pressure')}</span>
            </span>
            <div className="flex items-center space-x-1.5">
              {summary?.blood_pressure?.latest?.pulse_bpm && (
                <span className="text-[11px] bg-slate-200/80 text-slate-700 px-2 py-0.5 rounded-full font-medium">
                  {t('{0} bpm', summary.blood_pressure.latest.pulse_bpm)}
                </span>
              )}
              {latestBpAssess && (
                <span
                  className={`text-[11px] px-2 py-0.5 rounded-full font-bold ${
                    !latestBpAssess.isOutOfRange
                      ? 'bg-emerald-100 text-emerald-800'
                      : latestBpAssess.severity === 'CRITICAL'
                      ? 'bg-red-100 text-red-800 animate-pulse'
                      : latestBpAssess.severity === 'HIGH'
                      ? 'bg-rose-100 text-rose-800'
                      : latestBpAssess.status === 'HYPOTENSION'
                      ? 'bg-sky-100 text-sky-800'
                      : 'bg-amber-100 text-amber-800'
                  }`}
                >
                  {!latestBpAssess.isOutOfRange
                    ? t('Normal')
                    : latestBpAssess.severity === 'CRITICAL'
                    ? t('Crisis')
                    : latestBpAssess.severity === 'HIGH'
                    ? t('Stage 2')
                    : latestBpAssess.status === 'HYPOTENSION'
                    ? t('Low BP')
                    : t('Elevated')}
                </span>
              )}
            </div>
          </div>
          <div className="flex items-baseline space-x-2">
            <span className="text-3xl font-extrabold text-slate-900">
              {summary?.blood_pressure?.latest
                ? `${summary.blood_pressure.latest.systolic_mmHg}/${summary.blood_pressure.latest.diastolic_mmHg}`
                : '--/--'}
            </span>
            <span className="text-xs text-slate-500 font-semibold">mmHg</span>
          </div>
          <p className="text-[11px] text-slate-500 mt-2">
            {t('90-Day Avg:')}{' '}
            <strong className="text-slate-700">
              {summary?.blood_pressure?.avg_systolic_90_days && summary?.blood_pressure?.avg_diastolic_90_days
                ? `${summary.blood_pressure.avg_systolic_90_days}/${summary.blood_pressure.avg_diastolic_90_days}`
                : t('No logs')}
            </strong>
          </p>

          {/* Out-of-range Warning Notice */}
          {latestBpAssess?.isOutOfRange && (
            <div className="mt-2.5 text-[11px] bg-white/90 rounded-lg p-2.5 border border-rose-300/80 text-rose-950 shadow-xs">
              <div className="font-bold flex items-center space-x-1.5">
                <AlertTriangle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                <span>{latestBpAssess.warningTitle}</span>
              </div>
              <p className="mt-1 text-slate-600 text-[11px] leading-snug">
                {latestBpAssess.recommendation}
              </p>
              <p className="mt-1 text-slate-500 text-[11px]">{t('General guidance — follow your doctor’s plan.')}</p>
            </div>
          )}
        </div>

        {/* Weight & BMI Card */}
        <div className="bg-slate-50 rounded-xl p-4 border border-slate-100">
          <div className="flex items-center justify-between text-slate-500 text-xs font-medium mb-1">
            <span className="flex items-center space-x-1">
              <Scale className="w-3.5 h-3.5 text-medivault-primary" />
              <span>{t('Weight & BMI')}</span>
            </span>
            {summary?.weight?.latest?.bmi_category && (
              <span className="text-[11px] bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-full">
                {summary.weight.latest.bmi_category}
              </span>
            )}
          </div>
          <div className="flex items-baseline space-x-2">
            <span className="text-3xl font-extrabold text-slate-900">
              {summary?.weight?.latest?.weight_kg ?? '--'}
            </span>
            <span className="text-xs text-slate-500 font-semibold">kg</span>
            {summary?.weight?.current_bmi && (
              <span className="text-xs text-slate-400">{t('| BMI {0}', summary.weight.current_bmi)}</span>
            )}
          </div>
          <p className="text-[11px] text-slate-500 mt-2">
            {!summary?.weight?.latest
              ? t('No weight logged yet')
              : summary.weight.latest.height_cm
              ? t('Height: {0} cm', summary.weight.latest.height_cm)
              : t('Logged {0} • add height for BMI', new Date(summary.weight.latest.recorded_at).toLocaleDateString(dateLocale()))}
          </p>
        </div>
      </div>

      {/* Chart Filter Tabs & Legend Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 mb-3 pt-2 border-t border-slate-100">
        <div className="flex flex-wrap items-center gap-1.5 bg-slate-100/80 p-1 rounded-xl">
          <button
            type="button"
            onClick={() => setActiveChartTab('ALL')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center space-x-1.5 ${
              activeChartTab === 'ALL'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Layers className="w-3.5 h-3.5 text-slate-500" />
            <span>{t('All Trends (Dual Axis)')}</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveChartTab('GLUCOSE')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center space-x-1.5 ${
              activeChartTab === 'GLUCOSE'
                ? 'bg-white text-teal-800 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Activity className="w-3.5 h-3.5 text-medivault-primary" />
            <span>{t('Blood Glucose')}</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveChartTab('BP')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center space-x-1.5 ${
              activeChartTab === 'BP'
                ? 'bg-white text-rose-700 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Heart className="w-3.5 h-3.5 text-rose-500" />
            <span>{t('Blood Pressure')}</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveChartTab('WEIGHT')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center space-x-1.5 ${
              activeChartTab === 'WEIGHT'
                ? 'bg-white text-sky-700 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Scale className="w-3.5 h-3.5 text-sky-600" />
            <span>{t('Weight')}</span>
          </button>
        </div>

        {trendData.length > 0 && (
          <div className="text-[11px] text-slate-400 font-medium flex items-center space-x-2">
            <span>{t('{0} record{1} logged', trendData.length, pl(trendData.length))}</span>
            {activeChartTab === 'ALL' && (
              <span className="text-teal-700 font-semibold">{t('• Left: BP & Weight | Right: Glucose')}</span>
            )}
          </div>
        )}
      </div>

      {/* Trend Graph or Empty State */}
      <div className="h-72 w-full">
        {trendData.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center border border-dashed border-slate-200 rounded-xl text-center p-6 bg-slate-50/50">
            <Activity className="w-8 h-8 text-slate-300 mb-2" />
            <p className="text-sm font-semibold text-slate-600">{t('No Vitals History Yet')}</p>
            <p className="text-xs text-slate-400 mt-1 max-w-sm">
              {t('Log your blood glucose, blood pressure, or weight above to begin generating your clinical trend chart.')}
            </p>
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={trendData} margin={{ top: 10, right: activeChartTab === 'ALL' ? 25 : 15, left: 10, bottom: 5 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#F1F5F9" />
              <XAxis
                dataKey="id"
                stroke="#94A3B8"
                fontSize={11}
                tickLine={false}
                minTickGap={24}
                tickFormatter={(id) => trendData.find((pt) => pt.id === id)?.date ?? ''}
                padding={{ left: 35, right: 35 }}
              />
              <Tooltip content={<CustomTooltip />} />
              <Legend
                verticalAlign="top"
                height={32}
                iconType="circle"
                wrapperStyle={{ fontSize: '11px', fontWeight: 600, paddingBottom: '8px' }}
              />

              {activeChartTab === 'ALL' && (
                <>
                  {/* Left Axis for BP & Weight */}
                  <YAxis
                    yAxisId="left"
                    stroke="#94A3B8"
                    fontSize={11}
                    tickLine={false}
                    domain={[40, 'auto']}
                    tickFormatter={(v) => `${v}`}
                    label={{ value: t('BP / Weight (mmHg / kg)'), angle: -90, position: 'insideLeft', style: { fontSize: 10, fill: '#94A3B8' } }}
                  />
                  {/* Right Axis for Glucose */}
                  <YAxis
                    yAxisId="right"
                    orientation="right"
                    stroke="#087E8B"
                    fontSize={11}
                    tickLine={false}
                    domain={[0, 16]}
                    tickFormatter={(v) => `${v}`}
                    label={{ value: t('Glucose (mmol/L)'), angle: 90, position: 'insideRight', style: { fontSize: 10, fill: '#087E8B' } }}
                  />

                  <Line connectNulls
                    yAxisId="right"
                    type="monotone"
                    dataKey="glucose"
                    stroke="#087E8B"
                    strokeWidth={3}
                    dot={{ r: 5, fill: '#087E8B', stroke: '#fff', strokeWidth: 2 }}
                    activeDot={{ r: 7 }}
                    name={t('Blood Glucose (mmol/L)')}
                  />
                  <Line connectNulls
                    yAxisId="left"
                    type="monotone"
                    dataKey="systolic"
                    stroke="#E76F51"
                    strokeWidth={2.5}
                    dot={{ r: 4, fill: '#E76F51', stroke: '#fff', strokeWidth: 2 }}
                    activeDot={{ r: 6 }}
                    name={t('Systolic BP (mmHg)')}
                  />
                  <Line connectNulls
                    yAxisId="left"
                    type="monotone"
                    dataKey="diastolic"
                    stroke="#F4A261"
                    strokeWidth={2}
                    strokeDasharray="4 4"
                    dot={{ r: 4, fill: '#F4A261', stroke: '#fff', strokeWidth: 1.5 }}
                    activeDot={{ r: 6 }}
                    name={t('Diastolic BP (mmHg)')}
                  />
                  <Line connectNulls
                    yAxisId="left"
                    type="monotone"
                    dataKey="weight"
                    stroke="#0284C7"
                    strokeWidth={2}
                    dot={{ r: 4, fill: '#0284C7', stroke: '#fff', strokeWidth: 2 }}
                    activeDot={{ r: 6 }}
                    name={t('Weight (kg)')}
                  />
                </>
              )}

              {activeChartTab === 'GLUCOSE' && (
                <>
                  <YAxis
                    stroke="#087E8B"
                    fontSize={11}
                    tickLine={false}
                    domain={[0, 16]}
                    tickFormatter={(v) => `${v} mmol`}
                  />
                  <ReferenceLine y={7.0} stroke="#10B981" strokeDasharray="3 3" label={{ value: t('Fasting Upper (7.0)'), position: 'insideTopLeft', fill: '#10B981', fontSize: 10 }} />
                  <ReferenceLine y={10.0} stroke="#F59E0B" strokeDasharray="3 3" label={{ value: t('Post-Meal Target (10.0)'), position: 'insideTopLeft', fill: '#F59E0B', fontSize: 10 }} />
                  <ReferenceLine y={4.0} stroke="#3B82F6" strokeDasharray="3 3" label={{ value: t('Fasting Lower (4.0)'), position: 'insideBottomLeft', fill: '#3B82F6', fontSize: 10 }} />

                  <Line connectNulls
                    type="monotone"
                    dataKey="glucose"
                    stroke="#087E8B"
                    strokeWidth={3}
                    dot={{ r: 6, fill: '#087E8B', stroke: '#fff', strokeWidth: 2 }}
                    activeDot={{ r: 8 }}
                    name={t('Blood Glucose (mmol/L)')}
                  />
                </>
              )}

              {activeChartTab === 'BP' && (
                <>
                  <YAxis
                    stroke="#E76F51"
                    fontSize={11}
                    tickLine={false}
                    domain={[40, 180]}
                    tickFormatter={(v) => `${v} mmHg`}
                  />
                  <ReferenceLine y={120} stroke="#10B981" strokeDasharray="3 3" label={{ value: t('Normal Systolic (120)'), position: 'insideTopLeft', fill: '#10B981', fontSize: 10 }} />
                  <ReferenceLine y={80} stroke="#10B981" strokeDasharray="3 3" label={{ value: t('Normal Diastolic (80)'), position: 'insideBottomLeft', fill: '#10B981', fontSize: 10 }} />

                  <Line connectNulls
                    type="monotone"
                    dataKey="systolic"
                    stroke="#E76F51"
                    strokeWidth={3}
                    dot={{ r: 5, fill: '#E76F51', stroke: '#fff', strokeWidth: 2 }}
                    activeDot={{ r: 7 }}
                    name={t('Systolic (mmHg)')}
                  />
                  <Line connectNulls
                    type="monotone"
                    dataKey="diastolic"
                    stroke="#F4A261"
                    strokeWidth={2.5}
                    strokeDasharray="4 4"
                    dot={{ r: 5, fill: '#F4A261', stroke: '#fff', strokeWidth: 1.5 }}
                    activeDot={{ r: 7 }}
                    name={t('Diastolic (mmHg)')}
                  />
                  <Line connectNulls
                    type="monotone"
                    dataKey="pulse"
                    stroke="#EC4899"
                    strokeWidth={2}
                    strokeDasharray="2 2"
                    dot={{ r: 4, fill: '#EC4899', stroke: '#fff', strokeWidth: 1 }}
                    activeDot={{ r: 6 }}
                    name="Pulse (bpm)"
                  />
                </>
              )}

              {activeChartTab === 'WEIGHT' && (
                <>
                  <YAxis
                    stroke="#0284C7"
                    fontSize={11}
                    tickLine={false}
                    domain={['dataMin - 5', 'dataMax + 5']}
                    tickFormatter={(v) => `${v} kg`}
                  />
                  <Line connectNulls
                    type="monotone"
                    dataKey="weight"
                    stroke="#0284C7"
                    strokeWidth={3}
                    dot={{ r: 6, fill: '#0284C7', stroke: '#fff', strokeWidth: 2 }}
                    activeDot={{ r: 8 }}
                    name="Body Weight (kg)"
                  />
                </>
              )}
            </LineChart>
          </ResponsiveContainer>
        )}
      </div>

      {/* Log Modal */}
      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title={
          vitalType === 'GLUCOSE'
            ? t('Log Blood Glucose')
            : vitalType === 'BP'
            ? t('Log Blood Pressure')
            : vitalType === 'WEIGHT'
            ? t('Log Weight')
            : vitalType === 'PULSE'
            ? t('Log Heart Rate')
            : t('Log Symptoms')
        }
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          {vitalType === 'GLUCOSE' && (
            <>
              <div>
                <label htmlFor="log-field-1" className="block text-xs font-semibold text-slate-700 mb-1">
                  {t('Glucose Reading (mmol/L)')}
                </label>
                <input
                  id="log-field-1"
                  type="number"
                  step="0.1"
                  required
                  placeholder={t('e.g. {0}', '5.6')}
                  value={glucoseVal}
                  onChange={(e) => setGlucoseVal(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-teal-500 focus:outline-none text-sm"
                />
              </div>
              <div>
                <label htmlFor="log-field-2" className="block text-xs font-semibold text-slate-700 mb-1">{t('Measurement Context')}</label>
                <select
                  id="log-field-2"
                  value={context}
                  onChange={(e) => setContext(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none"
                >
                  <option value="FASTING">{t('Fasting (খালি পেটে)')}</option>
                  <option value="POST_MEAL">{t('Post Meal 2h (খাওয়ার ২ ঘণ্টা পর)')}</option>
                  <option value="BEDTIME">{t('Bedtime (রাতে ঘুমানোর আগে)')}</option>
                  <option value="RANDOM">{t('Random (যেকোনো সময়)')}</option>
                </select>
              </div>
              <div>
                <label htmlFor="log-field-3" className="block text-xs font-semibold text-slate-700 mb-1">{t('Notes (optional)')}</label>
                <input
                  id="log-field-3"
                  type="text"
                  maxLength={500}
                  value={glucoseNotes}
                  placeholder={t('e.g. after a long walk, missed breakfast')}
                  onChange={(e) => setGlucoseNotes(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-teal-500 focus:outline-none"
                />
              </div>

              {/* Live Real-Time Clinical Assessment & Recommendations */}
              {liveGlucoseAssessment && (
                <div
                  className={`p-3.5 rounded-xl border text-xs transition-all duration-200 ${
                    !liveGlucoseAssessment.isOutOfRange
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : liveGlucoseAssessment.severity === 'CRITICAL'
                      ? 'bg-red-50 border-red-300 text-red-900 animate-pulse'
                      : liveGlucoseAssessment.severity === 'HIGH'
                      ? 'bg-rose-50 border-rose-200 text-rose-900'
                      : 'bg-amber-50 border-amber-200 text-amber-900'
                  }`}
                >
                  <div className="flex items-center space-x-2 font-bold mb-1">
                    {!liveGlucoseAssessment.isOutOfRange ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    ) : liveGlucoseAssessment.severity === 'CRITICAL' ? (
                      <ShieldAlert className="w-4 h-4 text-red-600 shrink-0" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                    )}
                    <span className="font-semibold">{liveGlucoseAssessment.warningTitle}</span>
                    {liveGlucoseAssessment.isOutOfRange && (
                      <span className="ml-auto text-[11px] px-2 py-0.5 rounded-full font-bold uppercase tracking-wider bg-white/80 border border-current">
                        {t('Warning')}
                      </span>
                    )}
                  </div>
                  <p className="text-slate-700 leading-relaxed mb-2">{liveGlucoseAssessment.warningMessage}</p>
                  <div className="bg-white/85 rounded-lg p-2.5 border border-slate-200/60 shadow-2xs">
                    <span className="font-bold text-slate-800">{t('Recommendation:')} </span>
                    <span className="text-slate-600">{liveGlucoseAssessment.recommendation}</span>
                  </div>
                </div>
              )}
            </>
          )}

          {vitalType === 'BP' && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="log-field-4" className="block text-xs font-semibold text-slate-700 mb-1">{t('Systolic (mmHg)')}</label>
                  <input
                    id="log-field-4"
                    type="number"
                    required
                    placeholder={t('e.g. {0}', '120')}
                    value={systolic}
                    onChange={(e) => setSystolic(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="log-field-5" className="block text-xs font-semibold text-slate-700 mb-1">{t('Diastolic (mmHg)')}</label>
                  <input
                    id="log-field-5"
                    type="number"
                    required
                    placeholder={t('e.g. {0}', '80')}
                    value={diastolic}
                    onChange={(e) => setDiastolic(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  />
                </div>
              </div>
              <div>
                <label htmlFor="log-field-6" className="block text-xs font-semibold text-slate-700 mb-1">{t('Pulse (BPM)')}</label>
                <input
                  id="log-field-6"
                  type="number"
                  placeholder={t('e.g. {0}', '72')}
                  value={pulse}
                  onChange={(e) => setPulse(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                />
              </div>

              {/* Live Real-Time Clinical Assessment & Recommendations */}
              {liveBpAssessment && (
                <div
                  className={`p-3.5 rounded-xl border text-xs transition-all duration-200 ${
                    !liveBpAssessment.isOutOfRange
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : liveBpAssessment.severity === 'CRITICAL'
                      ? 'bg-red-50 border-red-300 text-red-900 animate-pulse'
                      : liveBpAssessment.severity === 'HIGH'
                      ? 'bg-rose-50 border-rose-200 text-rose-900'
                      : liveBpAssessment.status === 'HYPOTENSION'
                      ? 'bg-sky-50 border-sky-200 text-sky-900'
                      : 'bg-amber-50 border-amber-200 text-amber-900'
                  }`}
                >
                  <div className="flex items-center space-x-2 font-bold mb-1">
                    {!liveBpAssessment.isOutOfRange ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    ) : liveBpAssessment.severity === 'CRITICAL' ? (
                      <ShieldAlert className="w-4 h-4 text-red-600 shrink-0" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                    )}
                    <span className="font-semibold">{liveBpAssessment.warningTitle}</span>
                    {liveBpAssessment.isOutOfRange && (
                      <span className="ml-auto text-[11px] px-2 py-0.5 rounded-full font-bold uppercase tracking-wider bg-white/80 border border-current">
                        {t('Warning')}
                      </span>
                    )}
                  </div>
                  <p className="text-slate-700 leading-relaxed mb-2">{liveBpAssessment.warningMessage}</p>
                  <div className="bg-white/85 rounded-lg p-2.5 border border-slate-200/60 shadow-2xs">
                    <span className="font-bold text-slate-800">{t('Recommendation:')} </span>
                    <span className="text-slate-600">{liveBpAssessment.recommendation}</span>
                  </div>
                </div>
              )}
              <div>
                <label htmlFor="log-field-7" className="block text-xs font-semibold text-slate-700 mb-1">{t('Notes (optional)')}</label>
                <input
                  id="log-field-7"
                  type="text"
                  maxLength={500}
                  value={otherNotes}
                  placeholder={t('e.g. left arm, after rest, felt dizzy')}
                  onChange={(e) => setOtherNotes(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-teal-500 focus:outline-none"
                />
              </div>
            </>
          )}

          {vitalType === 'WEIGHT' && (
            <div className="space-y-4">
              <div>
                <label htmlFor="log-field-8" className="block text-xs font-semibold text-slate-700 mb-1">
                  {t('Body Weight (kg)')} <span className="text-rose-500">*</span>
                </label>
                <input
                  id="log-field-8"
                  type="number"
                  step="0.1"
                  min="1"
                  max="400"
                  required
                  placeholder={t('e.g. {0}', '68.5')}
                  value={weightKg}
                  onChange={(e) => setWeightKg(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-teal-500 focus:outline-none"
                />
                <p className="text-[11px] text-slate-400 mt-1">{t('Acceptable range: 1.0 – 400.0 kg')}</p>
              </div>

              <div>
                <label htmlFor="log-field-9" className="block text-xs font-semibold text-slate-700 mb-1">
                  {t('Height (cm)')} <span className="text-slate-400 font-normal">{t('(Optional, for BMI calculation)')}</span>
                </label>
                <input
                  id="log-field-9"
                  type="number"
                  step="0.5"
                  min="30"
                  max="300"
                  placeholder={summary?.weight?.latest?.height_cm ? t('Current: {0} cm', summary.weight.latest.height_cm) : 'e.g. 172'}
                  value={heightCm}
                  onChange={(e) => setHeightCm(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-teal-500 focus:outline-none"
                />
                <p className="text-[11px] text-slate-400 mt-1">
                  {t('Entering height updates your profile and calculates Body Mass Index (BMI).')}
                </p>
              </div>
              <div>
                <label htmlFor="log-field-10" className="block text-xs font-semibold text-slate-700 mb-1">{t('Notes (optional)')}</label>
                <input
                  id="log-field-10"
                  type="text"
                  maxLength={500}
                  value={otherNotes}
                  placeholder={t('e.g. before breakfast, with clothes')}
                  onChange={(e) => setOtherNotes(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-teal-500 focus:outline-none"
                />
              </div>
            </div>
          )}

          {vitalType === 'PULSE' && (
            <div className="space-y-4">
              <div>
                <label htmlFor="log-field-11" className="block text-xs font-semibold text-slate-700 mb-1">
                  {t('Heart rate (beats per minute)')} <span className="text-rose-500">*</span>
                </label>
                <input
                  id="log-field-11"
                  type="number"
                  min="25"
                  max="250"
                  required
                  placeholder={t('e.g. {0}', '72')}
                  value={heartRate}
                  onChange={(e) => setHeartRate(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-teal-500 focus:outline-none"
                />
                <p className="text-[11px] text-slate-400 mt-1">{t('Pulse taken with a BP reading is saved with that reading instead.')}</p>
              </div>
              <div>
                <span className="block text-xs font-semibold text-slate-700 mb-1">{t('Were you resting?')}</span>
                <div className="flex gap-2" role="radiogroup" aria-label={t('Were you resting?')}>
                  {(
                    [
                      ['yes', t('Resting')],
                      ['no', t('After activity')],
                      ['', t('Not sure')],
                    ] as const
                  ).map(([v, label]) => (
                    <button
                      key={label}
                      type="button"
                      role="radio"
                      aria-checked={atRest === v}
                      onClick={() => setAtRest(v)}
                      className={`px-3 py-1.5 rounded-lg border text-xs font-semibold ${
                        atRest === v ? 'bg-medivault-primary text-white border-medivault-primary' : 'border-slate-300 text-slate-700'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label htmlFor="log-field-12" className="block text-xs font-semibold text-slate-700 mb-1">{t('Notes (optional)')}</label>
                <input
                  id="log-field-12"
                  type="text"
                  maxLength={500}
                  value={otherNotes}
                  placeholder={t('e.g. after climbing stairs, felt palpitations')}
                  onChange={(e) => setOtherNotes(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-teal-500 focus:outline-none"
                />
              </div>
            </div>
          )}

          {vitalType === 'SYMPTOM' && (
            <div className="space-y-4">
              <div>
                <span className="block text-xs font-semibold text-slate-700 mb-1">{t('What are you feeling?')}</span>
                <div className="flex flex-wrap gap-1.5">
                  {COMMON_SYMPTOMS.map((sym) => {
                    const on = symptomTags.includes(sym);
                    return (
                      <button
                        key={sym}
                        type="button"
                        aria-pressed={on}
                        onClick={() => setSymptomTags((tags) => (on ? tags.filter((x) => x !== sym) : [...tags, sym]))}
                        className={`px-2.5 py-1 rounded-full border text-xs ${
                          on ? 'bg-medivault-primary text-white border-medivault-primary' : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                        }`}
                      >
                        {t(sym)}
                      </button>
                    );
                  })}
                </div>
                <input
                  type="text"
                  value={symptomOther}
                  onChange={(e) => setSymptomOther(e.target.value)}
                  placeholder={t('Other symptoms, separated by commas')}
                  className="mt-2 w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                />
              </div>
              <div>
                <span className="block text-xs font-semibold text-slate-700 mb-1">{t('How severe?')}</span>
                <div className="flex gap-2" role="radiogroup" aria-label={t('Severity')}>
                  {(['MILD', 'MODERATE', 'SEVERE'] as const).map((lvl) => (
                    <button
                      key={lvl}
                      type="button"
                      role="radio"
                      aria-checked={severity === lvl}
                      onClick={() => setSeverity(lvl)}
                      className={`flex-1 py-2 rounded-lg border text-xs font-semibold ${
                        severity === lvl
                          ? lvl === 'SEVERE'
                            ? 'bg-rose-600 text-white border-rose-600'
                            : 'bg-medivault-primary text-white border-medivault-primary'
                          : 'bg-white text-slate-700 border-slate-300'
                      }`}
                    >
                      {lvl === 'MILD' ? t('Mild') : lvl === 'MODERATE' ? t('Moderate') : t('Severe')}
                    </button>
                  ))}
                </div>
                {severity === 'SEVERE' && (
                  <p className="mt-2 text-xs text-rose-800 bg-rose-50 border border-rose-200 rounded-lg p-2">
                    {t('If symptoms are severe or getting worse, seek urgent help now — in Bangladesh call 999. Logging them here does not alert anyone.')}
                  </p>
                )}
              </div>
              <div>
                <label htmlFor="log-field-13" className="block text-xs font-semibold text-slate-700 mb-1">{t('Notes (optional)')}</label>
                <textarea
                  id="log-field-13"
                  rows={2}
                  maxLength={1000}
                  value={symptomNotes}
                  onChange={(e) => setSymptomNotes(e.target.value)}
                  placeholder={t('When it started, what makes it better or worse')}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                />
              </div>
            </div>
          )}

          <div>
            <label htmlFor="log-field-14" className="block text-xs font-semibold text-slate-700 mb-1">
              {vitalType === 'SYMPTOM' ? t('When did you notice this?') : t('When was this measured?')}
            </label>
            <input
              id="log-field-14"
              type="datetime-local"
              required
              value={recordedAt}
              max={toLocalInput(new Date())}
              onChange={(e) => setRecordedAt(e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
            />
          </div>

          {submitError && (
            <p role="alert" className="text-xs text-rose-800 bg-rose-50 border border-rose-200 rounded-lg p-2.5 whitespace-pre-line">
              {submitError}
            </p>
          )}

          <div className="flex justify-end space-x-2 pt-4">
            <button
              type="button"
              onClick={() => setIsModalOpen(false)}
              className="px-4 py-2 border border-slate-200 rounded-lg text-xs font-medium text-slate-600 hover:bg-slate-50"
            >
              {t('Cancel')}
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-4 py-2 bg-medivault-primary text-white rounded-lg text-xs font-semibold hover:bg-teal-700 disabled:opacity-50"
            >
              {isSubmitting ? t('Saving...') : t('Save Vital Reading')}
            </button>
          </div>
        </form>
      </Modal>

      {/* Post-Submit Clinical Safety Warning & Recommendation Dialog */}
      <Modal
        isOpen={!!postSubmitAlert}
        onClose={() => setPostSubmitAlert(null)}
        title={t('Reading Outside the Usual Range')}
      >
        {postSubmitAlert && (
          <div className="space-y-4">
            {/* Alert Header Banner */}
            <div
              className={`p-4 rounded-xl border ${
                postSubmitAlert.assessment.severity === 'CRITICAL'
                  ? 'bg-red-50 border-red-200 text-red-900'
                  : postSubmitAlert.assessment.severity === 'HIGH'
                  ? 'bg-rose-50 border-rose-200 text-rose-900'
                  : 'bg-amber-50 border-amber-200 text-amber-900'
              }`}
            >
              <div className="flex items-start space-x-3">
                <div className="p-2 rounded-lg bg-white/90 shadow-xs shrink-0 mt-0.5">
                  {postSubmitAlert.assessment.severity === 'CRITICAL' ? (
                    <ShieldAlert className="w-6 h-6 text-red-600" />
                  ) : (
                    <AlertTriangle className="w-6 h-6 text-amber-600" />
                  )}
                </div>
                <div>
                  <div className="flex items-center space-x-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-white/90 border border-current">
                      {postSubmitAlert.assessment.severity === 'CRITICAL'
                        ? t('Immediate Action Required')
                        : t('Out of Normal Range')}
                    </span>
                  </div>
                  <h4 className="text-sm sm:text-base font-bold mt-1 text-slate-900">
                    {postSubmitAlert.assessment.warningTitle}
                  </h4>
                  <p className="text-xs text-slate-600 mt-0.5">
                    {t('Logged Reading:')} <strong className="text-slate-900 font-mono">{postSubmitAlert.readingLabel}</strong>
                  </p>
                </div>
              </div>
            </div>

            {/* Clinical Warning Details */}
            <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200 text-xs text-slate-700 space-y-1">
              <h5 className="font-bold text-slate-800 flex items-center space-x-1.5">
                <Info className="w-3.5 h-3.5 text-medivault-primary" />
                <span>{t('Clinical Observation & Risk')}</span>
              </h5>
              <p className="leading-relaxed">{postSubmitAlert.assessment.warningMessage}</p>
            </div>

            {/* Actionable Recommendations */}
            <div className="bg-emerald-50/70 border border-emerald-200 p-3.5 rounded-xl text-xs space-y-1.5">
              <h5 className="font-bold text-emerald-900 flex items-center space-x-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                <span>{t('General guidance')}</span>
              </h5>
              <p className="text-slate-700 leading-relaxed font-normal">{postSubmitAlert.assessment.recommendation}</p>
              <p className="text-[11px] text-slate-500">
                {t('Standard guidance for this range, not personal medical advice. Follow your own doctor’s instructions.')}
              </p>
            </div>

            {/* Emergency Action if Critical */}
            {postSubmitAlert.assessment.isEmergency && (
              <div className="p-3 bg-red-100/80 border border-red-300 rounded-xl flex items-center justify-between">
                <div className="text-xs text-red-900">
                  <p className="font-bold">{t('Need Immediate Emergency Assistance?')}</p>
                  <p className="text-[11px] text-red-700">{t('Bangladesh National Emergency Service')}</p>
                </div>
                <a
                  href="tel:999"
                  className="flex items-center space-x-1.5 px-3.5 py-1.5 bg-red-600 text-white rounded-lg text-xs font-bold hover:bg-red-700 shadow-sm"
                >
                  <PhoneCall className="w-3.5 h-3.5" />
                  <span>{t('Call 999')}</span>
                </a>
              </div>
            )}

            {/* Action Buttons */}
            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setPostSubmitAlert(null)}
                className="w-full sm:w-auto px-5 py-2.5 bg-slate-900 text-white rounded-xl text-xs font-bold hover:bg-slate-800 transition"
              >
                {t('I understand')}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};

