import { apiClient } from './client';

export interface QueueEntry {
  id: string;
  clinic: string;
  clinic_name: string;
  doctor: string;
  doctor_name: string;
  doctor_specialties: string;
  patient: string;
  patient_name: string;
  patient_phone: string;
  family_member_name?: string | null;
  token_number: number;
  token_display: string;
  queue_date: string;
  state: 'WAITING' | 'CALLED_IN' | 'IN_CHAMBER' | 'DONE' | 'SKIPPED' | 'NO_SHOW';
  estimated_wait_minutes: number;
  called_at: string | null;
  completed_at: string | null;
  /** Token message (A07): SUBMITTED / FAILED / NO_CONTACT, and when it was last attempted. */
  notification_status?: '' | 'SUBMITTED' | 'FAILED' | 'NO_CONTACT';
  notified_at?: string | null;
  created_at: string;
}

export interface TokenMessage {
  status: 'SUBMITTED' | 'FAILED' | 'NO_CONTACT' | null;
  notified_at: string | null;
  has_email: boolean;
  subject: string;
  body: string;
}

export interface DoctorLiveQueue {
  success: boolean;
  date: string;
  doctor_name: string;
  current_patient: QueueEntry | null;
  called_patient: QueueEntry | null;
  next_waiting: QueueEntry[];
  stats: {
    total_registered: number;
    waiting_count: number;
    in_consultation: number;
    completed_count: number;
    skipped_count: number;
  };
}

export interface ChamberDisplay {
  doctor_id: string;
  doctor_name: string;
  specialties: string;
  chamber_number: string;
  current_token: string;
  current_state: string;
  upcoming_tokens: string[];
  waiting_count: number;
}

export interface ClinicDisplayResponse {
  success: boolean;
  clinic_name: string;
  branch: string;
  date: string;
  chambers: ChamberDisplay[];
}

export interface DailyQueueSummary {
  success: boolean;
  date: string;
  metrics: {
    total_registered: number;
    total_completed: number;
    total_waiting: number;
    total_in_chamber: number;
    total_skipped: number;
    total_no_show: number;
    // null = "Unavailable": no usable timestamps yet (PRD AS-8).
    avg_wait_minutes: number | null;
    avg_consultation_minutes: number | null;
    consultation_samples?: number;
    completed_with_incomplete_timestamps?: number;
    no_show_rate_percent: number | null;
  };
}

/** Honest wait estimate returned when a token is issued (PRD AS-4, design A04/A04a). */
export interface WaitEstimate {
  /** null = "Estimate unavailable": no completed visits to base it on. */
  minutes: number | null;
  patients_ahead: number;
  per_patient_minutes: number | null;
  /** How many completed visits the average uses, and from when. */
  samples: number;
  basis: 'TODAY' | 'LAST_30_DAYS' | 'NONE';
}

/** GET /assistant/queue/patients/lookup/ — masked identity only, no health data. */
export interface PatientLookup {
  found: boolean;
  phone: string;
  patient?: {
    display_name: string; // e.g. "Rahim A."
    gender: string | null;
    family_members: Array<{ id: string; first_name: string; relationship: string }>;
  };
  active_tokens_today?: Array<{ token: string; doctor_name: string; state: string; family_member_id: string | null }>;
}

export const queueApi = {
  lookupPatient: async (phone: string, clinicId?: string): Promise<PatientLookup> => {
    const params = new URLSearchParams({ phone });
    if (clinicId) params.append('clinic_id', clinicId);
    const { data } = await apiClient.get(`/assistant/queue/patients/lookup/?${params.toString()}`);
    return data;
  },

  // Assistant Desk
  assignToken: async (payload: {
    patient_phone: string;
    patient_name?: string;
    /** New patients only: lets them sign in later (codes are sent by email only). */
    patient_email?: string;
    doctor_id: string;
    clinic_id?: string;
    gender?: string;
    family_member_id?: string;
    /** Check in a booked appointment (A02): the token is linked to the booking. */
    appointment_id?: string;
  }): Promise<{
    data: QueueEntry;
    position_in_queue: number;
    estimated_wait_minutes: number;
    wait_estimate?: WaitEstimate;
    notification_status?: 'SUBMITTED' | 'FAILED' | 'NO_CONTACT';
  }> => {
    const { data } = await apiClient.post('/assistant/queue/assign-token/', payload);
    return data;
  },

  /** What the patient was (or would be) sent for this token. */
  getMessage: async (entryId: string): Promise<TokenMessage> => {
    const { data } = await apiClient.get(`/assistant/queue/${entryId}/message/`);
    return data.data;
  },
  /** Send the token message again (email), with a fresh wait estimate. */
  resendMessage: async (entryId: string): Promise<TokenMessage> => {
    const { data } = await apiClient.post(`/assistant/queue/${entryId}/message/`);
    return data.data;
  },

  getTodayQueue: async (clinicId?: string, doctorId?: string): Promise<QueueEntry[]> => {
    const params = new URLSearchParams();
    if (clinicId) params.append('clinic_id', clinicId);
    if (doctorId) params.append('doctor_id', doctorId);
    const { data } = await apiClient.get(`/assistant/queue/today/?${params.toString()}`);
    return data.data || [];
  },

  updateStatus: async (entryId: string, state: QueueEntry['state']): Promise<QueueEntry> => {
    const { data } = await apiClient.patch(`/assistant/queue/${entryId}/status/`, { state });
    return data.data;
  },

  getDailySummary: async (clinicId?: string): Promise<DailyQueueSummary> => {
    const url = clinicId ? `/assistant/queue/daily-summary/?clinic_id=${clinicId}` : '/assistant/queue/daily-summary/';
    const { data } = await apiClient.get(url);
    return data;
  },

  // Doctor Chamber
  getDoctorLiveQueue: async (): Promise<DoctorLiveQueue> => {
    const { data } = await apiClient.get('/doctor/queue/live/');
    return data;
  },

  doctorCallNext: async (entryId?: string) => {
    const { data } = await apiClient.post('/doctor/queue/call-next/', { entry_id: entryId });
    return data;
  },

  doctorStartConsultation: async (entryId: string) => {
    const { data } = await apiClient.post(`/doctor/queue/${entryId}/start-consultation/`);
    return data;
  },

  doctorFinishConsultation: async (entryId: string) => {
    const { data } = await apiClient.post(`/doctor/queue/${entryId}/finish-consultation/`);
    return data;
  },

  doctorSkipPatient: async (entryId: string) => {
    const { data } = await apiClient.post(`/doctor/queue/${entryId}/skip/`);
    return data;
  },

  /** Patient did not come in when called. */
  doctorNoShow: async (entryId: string) => {
    const { data } = await apiClient.post(`/doctor/queue/${entryId}/no-show/`);
    return data;
  },

  /** Called by mistake: back to waiting (audited). */
  doctorUndoCall: async (entryId: string) => {
    const { data } = await apiClient.post(`/doctor/queue/${entryId}/undo-call/`);
    return data;
  },

  // TV / Public Display
  getClinicDisplay: async (clinicId: string): Promise<ClinicDisplayResponse> => {
    const { data } = await apiClient.get(`/queue/display/${clinicId}/`);
    return data;
  },
};

