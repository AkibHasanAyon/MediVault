import { apiClient } from './client';

/** One person: an account holder or one of their family profiles. */
export interface RegistryPerson {
  patient_id: string;
  family_member_id: string | null;
  name: string;
  relationship: string | null;
  account_holder_name: string | null;
  phone: string;
  age: number | null;
  gender: string | null;
}

export interface ClinicAppointment extends RegistryPerson {
  id: string;
  scheduled_date: string;
  slot_time: string | null;
  status: 'BOOKED' | 'ARRIVED' | 'IN_CONSULTATION' | 'COMPLETED' | 'CANCELLED' | 'NO_SHOW';
  doctor_id: string;
  doctor_name: string;
  token: { display: string; state: string } | null;
}

export interface ClinicPatient extends RegistryPerson {
  last_visit: string | null;
  visits: number;
  next_appointment: string | null;
}

export interface DoctorPatient extends RegistryPerson {
  last_visit: string | null;
  visits: number;
  prescriptions: number;
  last_prescription: string | null;
  next_follow_up: string | null;
  sharing_now: boolean;
  sharing_until: string | null;
}

export interface DoctorHistoryPayload extends Omit<DoctorPatient, 'visits' | 'prescriptions'> {
  visits: Array<{ date: string; clinic: string; token: string }>;
  prescriptions: Array<{ id: string; date: string; diagnosis: string; medicines: number; follow_up_date: string | null; clinic: string | null }>;
}

export const registryApi = {
  /** Assistant (A02): bookings at their clinic for a day, with check-in state. */
  clinicAppointments: async (date?: string): Promise<ClinicAppointment[]> => {
    const { data } = await apiClient.get(`/assistant/queue/appointments/${date ? `?date=${date}` : ''}`);
    return data.data || [];
  },
  /** Assistant (A03): people who visited or booked at this clinic. */
  clinicPatients: async (q = ''): Promise<ClinicPatient[]> => {
    const { data } = await apiClient.get(`/assistant/queue/patients/?q=${encodeURIComponent(q)}`);
    return data.data || [];
  },
  /** Doctor (D02): people this doctor has seen, prescribed for, or who share with them now. */
  doctorPatients: async (q = '', filter: '' | 'sharing' | 'seen' = ''): Promise<DoctorPatient[]> => {
    const { data } = await apiClient.get(`/doctor/patients/?q=${encodeURIComponent(q)}${filter ? `&filter=${filter}` : ''}`);
    return data.data || [];
  },
  /** Doctor: own visits and prescriptions with one person. */
  doctorPatientHistory: async (patientId: string, familyMemberId?: string | null): Promise<DoctorHistoryPayload> => {
    const { data } = await apiClient.get(
      `/doctor/patients/${patientId}/history/${familyMemberId ? `?family_member_id=${familyMemberId}` : ''}`,
    );
    return data.data;
  },
};
