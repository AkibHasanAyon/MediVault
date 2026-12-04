import { apiClient } from './client';
import { profileQuery } from './profile';

export type RangeKey =
  | 'glucose_low'
  | 'glucose_fasting_high'
  | 'glucose_after_meal_high'
  | 'glucose_danger_low'
  | 'glucose_danger_high'
  | 'bp_systolic_high'
  | 'bp_diastolic_high'
  | 'bp_systolic_low'
  | 'bp_diastolic_low'
  | 'bp_crisis_systolic'
  | 'bp_crisis_diastolic';

/**
 * Warning / emergency ranges for one person (backend apps/health_logs/ranges.py).
 * `*_low` warn below; `*_high` warn at or above; `glucose_danger_low` emergency below;
 * `glucose_danger_high` / `bp_crisis_*` emergency above.
 */
export interface AlertRanges {
  values: Record<RangeKey, number>;
  defaults: Record<RangeKey, number>;
  custom_fields: RangeKey[];
  is_custom: boolean;
  fields: Array<{ key: RangeKey; label: string; unit: string; min: number; max: number; emergency: boolean }>;
  set_by_name: string | null;
  set_at: string | null;
  reason: string;
}

export const alertRangesApi = {
  /** The ranges that apply to the person being viewed (read-only for patients). */
  mine: async (): Promise<AlertRanges> => {
    const { data } = await apiClient.get(`/health-logs/alert-ranges/${profileQuery('?')}`);
    return data.data;
  },
  /** Doctor, during a consultation (active QR share) only. */
  forPatient: async (patientId: string): Promise<AlertRanges> => {
    const { data } = await apiClient.get(`/doctor/patients/${patientId}/alert-ranges/`);
    return data.data;
  },
  save: async (patientId: string, values: Partial<Record<RangeKey, number | null>>, reason: string): Promise<AlertRanges> => {
    const { data } = await apiClient.put(`/doctor/patients/${patientId}/alert-ranges/`, { ...values, reason });
    return data.data;
  },
  reset: async (patientId: string): Promise<AlertRanges> => {
    const { data } = await apiClient.delete(`/doctor/patients/${patientId}/alert-ranges/`);
    return data.data;
  },
};
