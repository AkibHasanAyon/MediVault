import { apiClient } from './client';
import { profileBody } from './profile';

/** What the patient chooses to release (backend GenerateQRInputSerializer). */
export interface ShareScope {
  all_documents: boolean;
  specific_document_ids: string[];
  vitals_90d: boolean;
  active_medications: boolean;
  family_member_id: string | null;
}

/** POST /sharing/qr/generate/ -> data (QRSharingService.generate_qr_share). */
export interface EphemeralQRData {
  share_id: string;
  token: string;
  signature: string;
  qr_payload: string; // medivault://consultation?token=...&share_id=...
  qr_base64: string;
  expires_at: string;
  expires_in_seconds: number;
  permitted_scope: ShareScope;
}

/** DoctorBriefService.get_patient_brief() — computed only from what the patient shared. */
export interface TenSecondBrief {
  patient_id: string;
  patient_name: string;
  patient_phone: string;
  blood_group: string | null;
  known_allergies: string | null;
  glucose_90_day_avg_mmol: number | null;
  glucose_readings_90d?: number;
  latest_bp: string; // "128/82 mmHg" or "Not recorded"
  bp_stage: 'NORMAL' | 'STAGE_1_HYPERTENSION' | 'STAGE_2_HYPERTENSION' | 'HYPERTENSIVE_CRISIS';
  danger_alerts_count_90d: number;
  active_medications: Array<{ name: string; strength: string; dosage_pattern: string; /** null when the patient never entered a supply */ refill_remaining_doses: number | null }>;
  recent_documents: Array<{ id: string; title: string; type: string; date: string }>;
  ai_three_bullet_summary: string[];
  synthesis_source?: 'AI' | 'TEMPLATE';
  generated_at: string;
  is_cached: boolean;
}

/** POST /sharing/scan/ -> data. */
export interface DoctorScanResult {
  share_id: string;
  expires_at: string;
  /** The person the pass is for: a family profile's own details when the pass is for one. */
  patient: {
    id: string;
    name: string;
    phone: string;
    family_member?: { id: string; name: string; relationship: string } | null;
    account_holder_name?: string | null;
    age?: number | null;
    gender?: string | null;
    blood_group: string | null;
    /** null for family profiles (allergies are only kept for account holders). */
    known_allergies: string | null;
    height_cm: number | null;
  };
  ten_second_brief: TenSecondBrief;
  permitted_documents: Array<{
    id: string;
    title: string;
    document_type: string;
    document_date: string | null;
    issuing_doctor_name?: string | null;
    user_confirmed?: boolean;
    processing_status?: string;
  }>;
  active_medications: Array<{
    id: string;
    name: string;
    generic_name?: string;
    strength: string;
    dosage_pattern: string;
    provenance?: 'CLINICIAN_AUTHORED' | 'OCR_EXTRACTED' | 'MANUAL_ENTRY';
    review_status?: 'PENDING_REVIEW' | 'CONFIRMED';
  }>;
  permitted_scope: ShareScope;
}

/** One open consultation share (ConsultationShareSerializer). */
export interface ActiveShare {
  id: string;
  doctor: string | null;
  doctor_name: string | null;
  doctor_bmdc: string | null;
  permitted_scope: ShareScope;
  is_active: boolean;
  expires_at: string;
  created_at: string;
}

/** A share with its history (GET /sharing/sessions/): status, what it covered, who opened what. */
export interface ShareRecord extends ActiveShare {
  status: 'ACTIVE' | 'EXPIRED' | 'REVOKED';
  revoked_at: string | null;
  family_member_name: string | null;
  shared_documents: Array<{ id: string; title: string; date: string | null }>;
  audit_logs: Array<{
    id: string;
    doctor_name: string;
    doctor_bmdc: string | null;
    action_summary: string;
    accessed_documents: Array<{ id: string; title: string; date: string | null }>;
    created_at: string;
  }>;
}

/** Machine-readable reasons the scan endpoint returns (PRD QR-4). */
export type ScanFailureCode =
  | 'TOKEN_INVALID'
  | 'TOKEN_EXPIRED'
  | 'TOKEN_REVOKED'
  | 'DOCTOR_NOT_AUTHORIZED'
  | 'SHARE_BOUND_TO_OTHER_DOCTOR';

export const DEFAULT_SHARE_SCOPE: Omit<ShareScope, 'family_member_id'> & { family_member_id?: string | null } = {
  all_documents: true,
  specific_document_ids: [],
  vitals_90d: true,
  active_medications: true,
};

export const sharingApi = {
  generateQR: async (scope: Partial<ShareScope> = DEFAULT_SHARE_SCOPE): Promise<EphemeralQRData> => {
    // A pass always covers exactly one person: the one currently being viewed (PRD FAM-5).
    const { data } = await apiClient.post('/sharing/qr/generate/', { ...scope, ...profileBody('family_member_id') });
    return data.data || data;
  },

  /** Revoke by the share's UUID (not the QR token). */
  revokeQR: async (shareId: string) => {
    const { data } = await apiClient.post(`/sharing/${shareId}/revoke/`);
    return data;
  },

  /** GET /sharing/sessions/active/ — the patient's shares that are still open. */
  listActiveShares: async (): Promise<ActiveShare[]> => {
    const { data } = await apiClient.get('/sharing/sessions/active/');
    return data.data || [];
  },

  /** GET /sharing/sessions/ — every pass this account created, newest first, with its access log. */
  listShares: async (): Promise<ShareRecord[]> => {
    const { data } = await apiClient.get('/sharing/sessions/');
    return data.results || data.data || data;
  },

  scanQR: async (token: string): Promise<DoctorScanResult> => {
    const { data } = await apiClient.post('/sharing/scan/', { token });
    return data.data || data;
  },
};
