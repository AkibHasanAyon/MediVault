import { apiClient } from './client';
import { profileQuery, getActiveFamilyMemberId } from './profile';

export interface DocumentEntity {
  id?: string;
  entity_type?: 'MEDICATION' | 'LAB_TEST' | 'DIAGNOSIS' | 'ALLERGY' | 'ADVICE' | string;
  category?: 'MEDICATION' | 'LAB_TEST' | 'DIAGNOSIS';
  entity_name?: string;
  normalized_name?: string;
  raw_text?: string;
  raw_snippet?: string;
  entity_value?: string;
  numerical_value?: number | null;
  unit?: string | null;
  reference_range?: string | null;
  is_abnormal?: boolean;
  confidence_score?: number;
  provenance?: string;
}

export interface MedicalDocument {
  id: string;
  patient_id?: string;
  title: string;
  document_type: 'PRESCRIPTION' | 'LAB_REPORT' | 'DISCHARGE' | 'DISCHARGE_SUMMARY' | 'RADIOLOGY' | 'OTHER';
  document_date: string;
  file_url: string;
  issuing_doctor_name?: string;
  issuing_clinic_name?: string;
  raw_ocr_text?: string;
  ocr_raw_text?: string;
  processing_status: 'PENDING' | 'PROCESSING_OCR' | 'EXTRACTING_AI' | 'COMPLETED' | 'FAILED' | 'UPLOADED' | 'EXTRACTION_COMPLETE';
  error_message?: string;
  user_confirmed?: boolean;
  is_patient_confirmed?: boolean;
  /** When the patient last reviewed/confirmed the extracted details. */
  confirmed_at?: string | null;
  /** Where document_date came from ('' = recorded before this was tracked). */
  document_date_source?: 'PATIENT' | 'EXTRACTED' | 'UPLOAD_DAY' | '';
  family_member?: string | null;
  family_member_name?: string | null;
  updated_at?: string;
  extracted_entities?: DocumentEntity[];
  medication_count?: number;
  lab_test_count?: number;
  diagnosis_count?: number;
  created_at: string;
}

/**
 * Open a document's original file in a new tab. The file is fetched with the user's token
 * (media is not public), so the tab is opened first — synchronously, to avoid popup blockers —
 * and pointed at the downloaded blob.
 */
export async function openDocumentFile(fileUrl: string) {
  const tab = window.open('', '_blank');
  try {
    const path = fileUrl.replace(/^.*?\/api\/v1/, '');
    const res = await apiClient.get(path, { responseType: 'blob' });
    const url = URL.createObjectURL(res.data as Blob);
    if (tab) tab.location.href = url;
    else window.location.assign(url);
    window.setTimeout(() => URL.revokeObjectURL(url), 5 * 60_000);
  } catch (err) {
    tab?.close();
    throw err;
  }
}

/** Download a document's original with the user's token, for an inline preview. */
export async function fetchDocumentBlob(fileUrl: string): Promise<Blob> {
  const path = fileUrl.replace(/^.*?\/api\/v1/, '');
  const res = await apiClient.get(path, { responseType: 'blob' });
  return res.data as Blob;
}

export const documentsApi = {
  getTimeline: async (type?: string): Promise<MedicalDocument[]> => {
    const url = type ? `/documents/?type=${type}${profileQuery('&')}` : `/documents/${profileQuery('?')}`;
    const { data } = await apiClient.get(url);
    return data.results || data;
  },

  getDocument: async (id: string): Promise<MedicalDocument> => {
    const { data } = await apiClient.get(`/documents/${id}/`);
    return data.data || data;
  },

  uploadDocument: async (formData: FormData): Promise<MedicalDocument> => {
    // File the upload under the person currently being viewed.
    const member = getActiveFamilyMemberId();
    if (member && !formData.has('family_member_id')) formData.append('family_member_id', member);
    const { data } = await apiClient.post('/documents/upload/', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    return data.data || data;
  },

  reviewDocument: async (
    id: string,
    payload: {
      title?: string;
      document_date?: string | null;
      document_type?: string;
      issuing_doctor_name?: string;
      issuing_clinic_name?: string;
      entities: Array<{
        id?: string;
        entity_type: string;
        entity_name: string;
        entity_value?: string;
        unit?: string;
        reference_range?: string;
        is_abnormal?: boolean;
        raw_snippet?: string;
      }>;
    }
  ): Promise<MedicalDocument> => {
    const { data } = await apiClient.put(`/documents/${id}/review/`, payload);
    return data.data || data;
  },

  confirmDocument: async (id: string) => {
    const { data } = await apiClient.post(`/documents/${id}/confirm/`);
    return data;
  },

  retryDocument: async (id: string) => {
    const { data } = await apiClient.post(`/documents/${id}/retry/`);
    return data;
  },

  deleteDocument: async (id: string) => {
    const { data } = await apiClient.delete(`/documents/${id}/`);
    return data;
  },
};

