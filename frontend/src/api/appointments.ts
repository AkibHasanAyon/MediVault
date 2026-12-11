import { apiClient } from './client';
import { apiErrorInfo } from '../utils/apiError';

export interface DirectoryDoctor {
  doctor_profile_id: string;
  name: string;
  specialty: string;
  chamber_number: string;
  session_days: string; // e.g. "Sat, Mon, Wed"
  session_start_time: string; // HH:MM
  session_end_time: string;
}

export interface DirectoryClinic {
  id: string;
  name: string;
  branch: string;
  address: string;
  doctors: DirectoryDoctor[];
}

export type AppointmentStatus = 'BOOKED' | 'ARRIVED' | 'IN_CONSULTATION' | 'COMPLETED' | 'CANCELLED' | 'NO_SHOW';

export interface Appointment {
  id: string;
  patient_name: string;
  family_member?: string | null;
  family_member_name: string | null;
  doctor: string;
  doctor_name: string;
  doctor_specialty: string;
  clinic: string;
  clinic_name: string;
  scheduled_date: string; // YYYY-MM-DD
  slot_time: string | null; // HH:MM:SS
  status: AppointmentStatus;
  pre_summary: string | null;
  created_at: string;
}

export interface PreVisitSummary {
  id: string;
  appointment: string;
  primary_concern: string;
  reported_symptoms: string;
  medication_side_effects: string;
  /** Prefixed by the backend with its provenance label (AI-generated or automated template). */
  ai_synthesized_brief: string;
  created_at: string;
}

export type FollowUpStatus = 'OVERDUE' | 'DUE_SOON' | 'UPCOMING';

/** A follow-up from the latest prescription a doctor wrote for one person (designs P23 / D12). */
export interface FollowUp {
  prescription_id: string;
  prescribed_on: string;
  due_date: string;
  status: FollowUpStatus;
  days_until_due: number;
  notes: string;
  diagnosis: string;
  doctor_profile_id: string;
  doctor_name: string;
  clinic_id: string | null;
  clinic_name: string | null;
  family_member_id: string | null;
  family_member_name: string | null;
  booked_appointment: { id: string; scheduled_date: string } | null;
  // doctor view only
  patient_name?: string;
  patient_phone?: string;
}

const rows = <T,>(data: unknown): T[] => {
  const d = data as { results?: T[]; data?: T[] } | T[] | null | undefined;
  if (Array.isArray(d)) return d;
  return d?.results || d?.data || [];
};

export const appointmentsApi = {
  /** GET /clinics/directory/ — active clinics and their verified doctors. */
  directory: async (): Promise<DirectoryClinic[]> => {
    const { data } = await apiClient.get('/clinics/directory/');
    return rows<DirectoryClinic>(data);
  },

  /** GET /appointments/follow-ups/ — the patient's open follow-ups. */
  followUps: async (): Promise<FollowUp[]> => {
    const { data } = await apiClient.get('/appointments/follow-ups/');
    return rows<FollowUp>(data);
  },

  /** GET /doctor/follow-ups/ — the doctor's patients due or overdue and not yet seen. */
  doctorFollowUpsDue: async (withinDays = 7): Promise<FollowUp[]> => {
    const { data } = await apiClient.get(`/doctor/follow-ups/?within_days=${withinDays}`);
    return rows<FollowUp>(data);
  },

  list: async (): Promise<Appointment[]> => {
    const { data } = await apiClient.get('/appointments/');
    return rows<Appointment>(data);
  },

  book: async (payload: {
    doctor: string;
    clinic: string;
    scheduled_date: string;
    slot_time?: string | null;
    family_member?: string | null;
  }): Promise<Appointment> => {
    const { data } = await apiClient.post('/appointments/', payload);
    return data.data || data;
  },

  /** Cancels (the record is kept). */
  cancel: async (id: string) => {
    await apiClient.delete(`/appointments/${id}/`);
  },

  getPreSummary: async (id: string): Promise<PreVisitSummary | null> => {
    try {
      const { data } = await apiClient.get(`/appointments/${id}/pre-summary/`);
      return data.data || data;
    } catch (err) {
      if (apiErrorInfo(err).status === 404) return null;
      throw err;
    }
  },

  submitPreSummary: async (
    id: string,
    payload: { primary_concern: string; reported_symptoms: string; medication_side_effects?: string },
  ): Promise<PreVisitSummary> => {
    const { data } = await apiClient.post(`/appointments/${id}/pre-summary/`, payload);
    return data.data || data;
  },
};
