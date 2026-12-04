import { apiClient } from './client';
import { profileQuery, profileBody } from './profile';

export interface GlucoseLog {
  id: string;
  glucose_value_mmol: number;
  glucose_value_mgdl: number;
  context: 'FASTING' | 'POST_MEAL' | 'BEDTIME' | 'RANDOM';
  recorded_at: string;
  is_danger: boolean;
  is_out_of_range?: boolean;
  warning_message?: string;
  recommendation?: string;
  clinical_assessment?: any;
  notes?: string;
}

export interface BloodPressureLog {
  id: string;
  systolic_mmHg: number;
  diastolic_mmHg: number;
  pulse_bpm: number;
  recorded_at: string;
  is_danger: boolean;
  bp_stage?: string;
  staging_display?: string;
  is_out_of_range?: boolean;
  warning_message?: string;
  recommendation?: string;
  clinical_assessment?: any;
}

export interface WeightLog {
  id: string;
  weight_kg: number;
  height_cm: number;
  bmi: number;
  bmi_category?: string;
  recorded_at: string;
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
  }) => {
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
  logBP: async (log: { systolic_mmHg: number; diastolic_mmHg: number; pulse_bpm?: number; recorded_at?: string; notes?: string }) => {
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
  getRange: async <T = any>(kind: 'glucose' | 'blood-pressure' | 'weight' | 'pulse', start: string, end: string): Promise<T[]> => {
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

