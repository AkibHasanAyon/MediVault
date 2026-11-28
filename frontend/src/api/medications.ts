import { apiClient } from './client';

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

export interface TodayMedicationsResponse {
  date: string;
  adherence_percentage?: number | null; // null when no doses are scheduled today
  doses_taken?: number;
  total_scheduled?: number;
  total_doses?: number;
  doses?: any[];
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
  refill_remaining_doses: number;
  refill_days_remaining?: number | null;
  refill_alert?: boolean;
  source_prescription: string | null;
  source_document: string | null;
  provenance: 'CLINICIAN_AUTHORED' | 'OCR_EXTRACTED' | 'MANUAL_ENTRY';
  /** PENDING_REVIEW medicines have no active reminders until the patient confirms them. */
  review_status: 'PENDING_REVIEW' | 'CONFIRMED';
  reminders?: Array<{ id: string; reminder_time: string; label: string; is_enabled: boolean }>;
}

export const medicationsApi = {
  getTodaySchedule: async (): Promise<TodayMedicationsResponse> => {
    const { data } = await apiClient.get('/medications/today/');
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
    const { data } = await apiClient.get('/medications/');
    return data.results || data.data || data;
  },

  /** Patient confirms a new (prescribed or extracted) medicine; its reminders start (PRD §7.4). */
  confirmReview: async (medicationId: string, reminderTimes?: string[]) => {
    const { data } = await apiClient.post(
      `/medications/${medicationId}/confirm-review/`,
      reminderTimes ? { reminder_times: reminderTimes } : {},
    );
    return data;
  },
};

