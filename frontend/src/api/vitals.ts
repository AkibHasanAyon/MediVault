import { apiClient } from './client';
import { profileQuery, profileBody } from './profile';

/** The server's own reading assessment (alert_engine), using the patient's effective ranges. */
export interface ServerAssessment {
  is_out_of_range?: boolean;
  is_emergency?: boolean;
  warning_title?: string;
  warning_message?: string;
  recommendation?: string;
  [key: string]: unknown;
}

export type GlucoseContext = 'FASTING' | 'POST_MEAL' | 'BEDTIME' | 'RANDOM';

/** As BloodGlucoseLogSerializer returns it. `context` is accepted on save only; reads carry `reading_type`. */
export interface GlucoseLog {
  id: string;
  glucose_value_mmol: number | string;
  reading_type: GlucoseContext;
  recorded_at: string;
  is_danger: boolean;
  is_out_of_range?: boolean;
  warning_message?: string;
  recommendation?: string;
  clinical_assessment?: ServerAssessment;
  notes?: string;
  family_member_name?: string | null;
}

/** As BloodPressureLogSerializer returns it. */
export interface BloodPressureLog {
  id: string;
  systolic_mmHg: number;
  diastolic_mmHg: number;
  pulse_bpm: number | null;
  recorded_at: string;
  is_crisis?: boolean;
  bp_stage?: string;
  is_out_of_range?: boolean;
  warning_message?: string;
  recommendation?: string;
  clinical_assessment?: ServerAssessment;
  notes?: string;
  family_member_name?: string | null;
}

/** As WeightLogSerializer returns it. */
export interface WeightLog {
  id: string;
  weight_kg: number | string;
  height_cm: number | string | null;
  bmi: number | string | null;
  bmi_category?: string;
  recorded_at: string;
  notes?: string;
}

/** As PulseLogSerializer returns it. */
export interface PulseLog {
  id: string;
  pulse_bpm: number;
  at_rest: boolean | null;
  recorded_at: string;
  notes?: string;
}

/** What each Trends kind returns. */
export interface RangeLogs {
  glucose: GlucoseLog;
  'blood-pressure': BloodPressureLog;
  weight: WeightLog;
  pulse: PulseLog;
}

export interface DangerAlert {
  id: string;
  alert_type: 'HYPOGLYCEMIA' | 'HYPERGLYCEMIA' | 'HYPERTENSIVE_CRISIS';
  threshold_rule: string;
  trigger_value: string;
  instruction_text: string;
  family_member_name?: string | null;
  is_acknowledged: boolean;
  /** Audit: when and by whom it was marked as seen. */
  acknowledged_at?: string | null;
  acknowledged_by_name?: string | null;
  created_at: string;
}

export interface VitalsSummary {
  latest_glucose?: GlucoseLog | null;
  seven_day_avg_glucose?: number | null;
  latest_bp?: BloodPressureLog | null;
  latest_weight?: WeightLog | null;
  unacknowledged_danger_alerts_count?: number;
  active_danger_alerts?: DangerAlert[];
  glucose: {
    latest: GlucoseLog | null;
    avg_7_days?: number | null;
    avg_30_days?: number | null;
    avg_90_days: number | null;
    danger_count_30_days: number;
  };
  blood_pressure: {
    latest: BloodPressureLog | null;
    avg_systolic_90_days: number | null;
    avg_diastolic_90_days: number | null;
    crisis_count_30_days: number;
  };
  weight: {
    latest: WeightLog | null;
    current_bmi: number | null;
  };
}

export const vitalsApi = {
  getSummary: async (): Promise<VitalsSummary> => {
    const { data } = await apiClient.get(`/health-logs/vitals/summary/${profileQuery('?')}`);
    const raw = data.data || data || {};
    return {
      latest_glucose: raw.latest_glucose || null,
      seven_day_avg_glucose: raw.seven_day_avg_glucose || null,
      latest_bp: raw.latest_bp || null,
      latest_weight: raw.latest_weight || null,
      unacknowledged_danger_alerts_count: raw.unacknowledged_danger_alerts_count || 0,
      active_danger_alerts: raw.active_danger_alerts || [],
      glucose: raw.glucose || {
        latest: raw.latest_glucose || null,
        avg_90_days: raw.seven_day_avg_glucose || null,
        danger_count_30_days: raw.unacknowledged_danger_alerts_count || 0,
      },
      blood_pressure: raw.blood_pressure || {
        latest: raw.latest_bp || null,
        avg_systolic_90_days: null,
        avg_diastolic_90_days: null,
        crisis_count_30_days: 0,
      },
      weight: raw.weight || {
        latest: raw.latest_weight || null,
        current_bmi: raw.latest_weight?.bmi || null,
      },
    };
  },

  getGlucoseLogs: async (limit = 30): Promise<GlucoseLog[]> => {
    const { data } = await apiClient.get(`/health-logs/glucose/?limit=${limit}${profileQuery('&')}`);
    return data.results || data;
  },

  logGlucose: async (log: {
    glucose_value?: number;
    glucose_value_mmol?: number;
    glucose_value_mgdl?: number;
    unit?: 'mmol' | 'mgdl';
    context?: string;
    reading_type?: string;
    notes?: string;
    /** ISO time the reading was taken; defaults to now on the server. */
    recorded_at?: string;
  }): Promise<GlucoseLog> => {
    const payload = {
      glucose_value_mmol: log.glucose_value_mmol ?? (log.unit === 'mgdl' ? undefined : log.glucose_value),
      glucose_value_mgdl: log.glucose_value_mgdl ?? (log.unit === 'mgdl' ? log.glucose_value : undefined),
      reading_type: log.reading_type ?? log.context ?? 'FASTING',
      notes: log.notes ?? '',
      ...(log.recorded_at ? { recorded_at: log.recorded_at } : {}),
    };
    const { data } = await apiClient.post('/health-logs/glucose/', { ...payload, ...profileBody() });
    return data;
  },

  getBPLogs: async (limit = 30): Promise<BloodPressureLog[]> => {
    const { data } = await apiClient.get(`/health-logs/blood-pressure/?limit=${limit}${profileQuery('&')}`);
    return data.results || data;
  },

  getWeightLogs: async (limit = 30): Promise<WeightLog[]> => {
    const { data } = await apiClient.get(`/health-logs/weight/?limit=${limit}${profileQuery('&')}`);
    return data.results || data;
  },

  /** pulse_bpm is optional: never send a value the patient did not enter. */
  logBP: async (log: { systolic_mmHg: number; diastolic_mmHg: number; pulse_bpm?: number; recorded_at?: string; notes?: string }): Promise<BloodPressureLog> => {
    const payload: Record<string, unknown> = { systolic_mmHg: log.systolic_mmHg, diastolic_mmHg: log.diastolic_mmHg };
    if (log.notes) payload.notes = log.notes;
    if (log.pulse_bpm != null && Number.isFinite(log.pulse_bpm)) payload.pulse_bpm = log.pulse_bpm;
    if (log.recorded_at) payload.recorded_at = log.recorded_at;
    const { data } = await apiClient.post('/health-logs/blood-pressure/', { ...payload, ...profileBody() });
    return data;
  },

  /** Record that the patient has seen this danger alert (POST /danger-alerts/{id}/acknowledge/). */
  acknowledgeDangerAlert: async (alertId: string): Promise<DangerAlert> => {
    const { data } = await apiClient.post(`/health-logs/danger-alerts/${alertId}/acknowledge/`);
    return data.data || data;
  },

  logWeight: async (log: { weight_kg: number; height_cm?: number; recorded_at?: string; notes?: string }) => {
    const { data } = await apiClient.post('/health-logs/weight/', { ...log, ...profileBody() });
    return data;
  },

  /** Heart rate as its own entry: POST /health-logs/pulse/. */
  logPulse: async (log: { pulse_bpm: number; at_rest?: boolean | null; notes?: string; recorded_at?: string }) => {
    const { data } = await apiClient.post('/health-logs/pulse/', { ...log, ...profileBody() });
    return data;
  },

  /** Readings of one kind within a date range, for Trends (newest first). */
  getRange: async <K extends keyof RangeLogs>(kind: K, start: string, end: string): Promise<RangeLogs[K][]> => {
    const { data } = await apiClient.get(`/health-logs/${kind}/?start_date=${start}&end_date=${end}${profileQuery('&')}`);
    return data.results || data.data || data;
  },

  /** POST /health-logs/symptoms/ (SymptomNoteSerializer). */
  logSymptom: async (log: {
    symptom_tags: string; // comma-separated, e.g. "Dizziness, Headache"
    severity: 'MILD' | 'MODERATE' | 'SEVERE';
    notes?: string;
    onset_time?: string;
    recorded_at?: string;
  }) => {
    const { data } = await apiClient.post('/health-logs/symptoms/', { ...log, ...profileBody() });
    return data;
  },

  /** GET /health-logs/danger-alerts/ — all alerts, acknowledged or not, newest first. */
  listDangerAlerts: async (): Promise<DangerAlert[]> => {
    const { data } = await apiClient.get(`/health-logs/danger-alerts/${profileQuery('?')}`);
    const rows: DangerAlert[] = data?.results || data?.data || data || [];
    return [...rows].sort((a, b) => b.created_at.localeCompare(a.created_at));
  },
};

