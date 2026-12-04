import { apiClient } from './client';

/** One row of the prescription pad (backend PrescriptionMedicationSerializer). */
export interface PrescribedMedicine {
  brand_name: string;
  generic_name: string;
  strength: string;
  dosage_form: string; // Tablet | Capsule | Syrup | Injection
  frequency: string; // e.g. 1+0+1
  timing_relation: string; // Before Food | After Food | With Food | Any Time
  duration_days: number;
  special_instructions: string;
}

export type InteractionSeverity = 'CONTRAINDICATED' | 'SEVERE' | 'MODERATE' | 'INFO';

/** POST /prescriptions/check-interactions/ response. */
export interface DrugInteractionResult {
  interactions_count: number;
  has_contraindicated: boolean;
  has_severe: boolean;
  interactions: Array<{
    drug_a: string;
    drug_b: string;
    severity: InteractionSeverity;
    clinical_effect: string;
    management_advice: string;
    /** True when one drug is already on the patient's active list (not on this prescription). */
    involves_existing_medication: boolean;
    requires_doctor_override: boolean;
  }>;
  /** MediVault only knows the pairs in its local rule table (PRD DR-6). */
  coverage: 'LOCAL_RULE_TABLE_ONLY' | string;
  /** Present when nothing matched: never a safety confirmation. */
  status?: 'NO_KNOWN_INTERACTION';
  message?: string;
}

/** POST /prescriptions/ body (backend PrescriptionCreateSerializer). */
export interface CreatePrescriptionPayload {
  patient: string; // PatientProfile id
  family_member?: string | null;
  clinic?: string | null;
  chief_complaints: string;
  clinical_findings?: string;
  diagnosis: string;
  follow_up_date?: string | null; // YYYY-MM-DD
  follow_up_notes?: string;
  clinical_override_notes?: string;
  medications: PrescribedMedicine[];
}

/** GET /prescriptions/ row (backend PrescriptionDetailSerializer). */
export interface PrescriptionSummary {
  id: string;
  patient: string;
  patient_name: string;
  family_member?: string | null;
  family_member_name?: string | null;
  doctor_name?: string;
  clinic_name?: string | null;
  diagnosis: string;
  chief_complaints: string;
  follow_up_date: string | null;
  follow_up_notes: string;
  medications: Array<PrescribedMedicine & { id: string }>;
  created_at: string;
}

export const prescriptionsApi = {
  getPrescription: async (id: string): Promise<PrescriptionSummary & { doctor_name: string; doctor_bmdc?: string }> => {
    const { data } = await apiClient.get(`/prescriptions/${id}/`);
    return data.data || data;
  },

  listPrescriptions: async (): Promise<PrescriptionSummary[]> => {
    const { data } = await apiClient.get('/prescriptions/');
    return data.results || data.data || data;
  },

  checkInteractions: async (payload: { patient_id?: string; generics: string[] }): Promise<DrugInteractionResult> => {
    const { data } = await apiClient.post('/prescriptions/check-interactions/', payload);
    return data.data || data;
  },

  createPrescription: async (payload: CreatePrescriptionPayload) => {
    const { data } = await apiClient.post('/prescriptions/', payload);
    return data.data || data;
  },

  /** Download the PDF with the user's token (a plain link would not send Authorization). */
  downloadPdf: async (prescriptionId: string) => {
    const res = await apiClient.get(`/prescriptions/${prescriptionId}/pdf/`, { responseType: 'blob' });
    const url = URL.createObjectURL(res.data as Blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Prescription_${prescriptionId}.pdf`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  },
};
