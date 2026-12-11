import { apiClient } from './client';
import { profileQuery } from './profile';

export interface MedicationReminder {
  id: string;
  medication_id: string;
  brand_name: string;
  generic_name: string;
  strength: string;
  dose_time: string; // HH:MM:SS
  time_slot: 'MORNING' | 'NOON' | 'NIGHT';
  status: 'PENDING' | 'TAKEN' | 'SKIPPED' | 'SNOOZED';
  instructions: string;
  notification_enabled: boolean;
}

/** One scheduled dose in GET /medications/today/ (`doses`). */
export interface TodayDose {
  medication_id: string;
  medication_name: string;
  strength: string;
  dosage_pattern?: string;
  reminder_id: string;
  reminder_time: string; // e.g. "08:00 AM"
  raw_time?: string;
  label?: string;
  status: 'PENDING' | 'TAKEN' | 'SKIPPED' | 'SNOOZED';
  refill_remaining_doses?: number | null;
  logged_at?: string | null;
}

export interface TodayMedicationsResponse {
  date: string;
  adherence_percentage?: number | null; // null when no doses are scheduled today
  doses_taken?: number;
  total_scheduled?: number;
  total_doses?: number;
  doses?: TodayDose[];
  schedule?: {
    morning: MedicationReminder[];
    noon: MedicationReminder[];
    night: MedicationReminder[];
  };
}

/** GET /medications/ row (backend MedicationSerializer). */
export interface Medication {
  id: string;
  family_member: string | null;
  name: string;
  generic_name: string;
  strength: string;
  dosage_pattern: string;
  is_active: boolean;
  start_date: string;
  end_date: string | null;
  /** Meaningful only when supply_tracked (the patient entered how many doses they have). */
  refill_remaining_doses: number;
  supply_tracked?: boolean;
  supply_updated_at?: string | null;
  refill_days_remaining?: number | null;
  /** Estimated date the supply runs out at the current schedule. */
  refill_runs_out_on?: string | null;
  refill_alert?: boolean;
  source_prescription: string | null;
  source_document: string | null;
  provenance: 'CLINICIAN_AUTHORED' | 'OCR_EXTRACTED' | 'MANUAL_ENTRY';
  /** PENDING_REVIEW medicines have no active reminders until the patient confirms them. */
  review_status: 'PENDING_REVIEW' | 'CONFIRMED';
  reminders?: Array<{ id: string; reminder_time: string; label: string; is_enabled: boolean }>;
}

export interface DoseLog {
  id: string;
  action: 'TAKEN' | 'SKIPPED' | 'SNOOZED';
  scheduled_time: string;
  recorded_time: string;
  skip_reason: string;
}

export interface MedicationAdherenceStats {
  period_days: number;
  adherence_percentage: number | null;
  taken_count: number;
  skipped_count: number;
  missed_count: number;
  scheduled_doses: number;
}

export const medicationsApi = {
  getTodaySchedule: async (): Promise<TodayMedicationsResponse> => {
    const { data } = await apiClient.get(`/medications/today/${profileQuery('?')}`);
    return data.data || data;
  },

  logDoseStatus: async (reminderId: string, action: 'TAKEN' | 'SKIPPED' | 'SNOOZED', reason?: string) => {
    const { data } = await apiClient.post(`/medications/reminders/${reminderId}/action/`, {
      action,
      reason,
    });
    return data;
  },

  getActiveMedications: async (): Promise<Medication[]> => {
    const { data } = await apiClient.get(`/medications/${profileQuery('?')}`);
    return data.results || data.data || data;
  },

  getMedication: async (id: string): Promise<Medication> => {
    const { data } = await apiClient.get(`/medications/${id}/`);
    return data.data || data;
  },

  /** GET /medications/{id}/history/ — dose log (taken / skipped with reason / snoozed), newest first. */
  getHistory: async (id: string, days = 30): Promise<DoseLog[]> => {
    const { data } = await apiClient.get(`/medications/${id}/history/?days=${days}`);
    return data.data || [];
  },

  /** GET /medications/adherence-stats/?medication_id= — completed days only (today excluded). */
  getAdherence: async (id: string, days = 30): Promise<MedicationAdherenceStats> => {
    const { data } = await apiClient.get(`/medications/adherence-stats/?medication_id=${id}&days=${days}`);
    return data.data || data;
  },

  /** Patient confirms a new (prescribed or extracted) medicine; its reminders start (PRD §7.4). */
  confirmReview: async (medicationId: string, reminderTimes?: string[]) => {
    const { data } = await apiClient.post(
      `/medications/${medicationId}/confirm-review/`,
      reminderTimes ? { reminder_times: reminderTimes } : {},
    );
    return data;
  },

  /** Supply tracking (T10.28): set the count, add a refill, or stop tracking (null). */
  setSupply: async (medicationId: string, change: { doses_on_hand?: number | null; add_doses?: number }): Promise<Medication> => {
    const { data } = await apiClient.post(`/medications/${medicationId}/supply/`, change);
    return data.data || data;
  },

  /** Replace the reminder times of a confirmed medicine; [] turns reminders off (P21c). */
  setReminders: async (medicationId: string, reminderTimes: string[]): Promise<Medication> => {
    const { data } = await apiClient.post(`/medications/${medicationId}/reminders/`, { reminder_times: reminderTimes });
    return data.data || data;
  },
};

