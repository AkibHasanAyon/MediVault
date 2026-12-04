import { apiClient } from './client';
import { profileQuery } from './profile';

export type LabOrderStatus = 'ORDERED' | 'RESULT_LINKED' | 'REVIEWED' | 'CANCELLED';

export interface LabOrder {
  id: string;
  status: LabOrderStatus;
  tests: string[];
  notes: string;
  ordered_at: string;
  doctor_name: string;
  clinic_name: string | null;
  patient_id: string;
  family_member_id: string | null;
  person_name: string;
  result_document_id: string | null;
  result_linked_at: string | null;
  reviewed_at: string | null;
  review_note: string;
  result?: {
    title: string;
    document_date: string;
    uploaded_at: string;
    user_confirmed: boolean;
    processing_status: string;
    file_url?: string | null;
    values?: Array<{ name: string; value: string; unit: string; reference_range: string; is_abnormal: boolean; type: string; provenance: string }>;
  };
}

const save = (blob: Blob, filename: string) => {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
};

/** Lab orders (D07a, D11) and the doctor-built patient report (D13). */
export const labsApi = {
  // doctor
  doctorOrders: async (status: 'new' | 'reviewed' | 'open' | 'all' = 'all', patientId?: string): Promise<LabOrder[]> => {
    const { data } = await apiClient.get(`/doctor/lab-orders/?status=${status}${patientId ? `&patient=${patientId}` : ''}`);
    return data.data || [];
  },
  order: async (patientId: string, tests: string, notes: string): Promise<LabOrder> => {
    const { data } = await apiClient.post('/doctor/lab-orders/', { patient: patientId, tests, notes });
    return data.data;
  },
  get: async (id: string): Promise<LabOrder> => {
    const { data } = await apiClient.get(`/doctor/lab-orders/${id}/`);
    return data.data;
  },
  review: async (id: string, note: string): Promise<LabOrder> => {
    const { data } = await apiClient.post(`/doctor/lab-orders/${id}/review/`, { note });
    return data.data;
  },
  cancel: async (id: string): Promise<LabOrder> => {
    const { data } = await apiClient.post(`/doctor/lab-orders/${id}/cancel/`);
    return data.data;
  },
  /** PDF of what the patient shares with this pass, for a period (D13). */
  buildReport: async (patientId: string, start: string, end: string) => {
    const res = await apiClient.post(`/doctor/patients/${patientId}/report/`, { start_date: start, end_date: end }, { responseType: 'blob' });
    save(res.data as Blob, `patient-report-${start}-to-${end}.pdf`);
  },
  // patient
  mine: async (): Promise<LabOrder[]> => {
    const { data } = await apiClient.get(`/lab-orders/${profileQuery('?')}`);
    return data.data || [];
  },
  attach: async (id: string, documentId: string): Promise<LabOrder> => {
    const { data } = await apiClient.post(`/lab-orders/${id}/attach/`, { document_id: documentId });
    return data.data;
  },
  detach: async (id: string): Promise<LabOrder> => {
    const { data } = await apiClient.post(`/lab-orders/${id}/detach/`);
    return data.data;
  },
};

export const downloadBlob = save;
