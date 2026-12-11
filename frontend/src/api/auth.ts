import { apiClient } from './client';
import { getLanguage } from '../i18n';

export interface UserProfile {
  id: string;
  phone_number: string;
  full_name: string;
  email: string | null;
  role: 'PATIENT' | 'DOCTOR' | 'ASSISTANT' | 'ADMIN';
  preferred_language?: 'en' | 'bn';
  is_phone_verified: boolean;
  patient_profile_id?: string;
  doctor_profile_id?: string;
  assistant_profile_id?: string;
  clinic_id?: string;
  bmdc_number?: string;
  // Doctor extras
  is_verified_practitioner?: boolean;
  /** When an administrator verified the BM&DC registration. */
  verified_at?: string | null;
  specialty?: string;
  clinics?: Array<{ id: string; name: string; branch: string; chamber_number: string }>;
  // Assistant extras
  desk_serial?: string;
  clinic_name?: string;
  clinic_branch?: string;
  clinic_doctors?: ClinicDoctor[];
  /** False until an administrator approves the desk. */
  desk_active?: boolean;
  /** False until the current Terms of use & Privacy notice is accepted (P03b/P03g). */
  terms_accepted?: boolean;
  terms_version_current?: string;
  /** Patients only: the health details they can edit in Settings. */
  health_profile?: HealthProfile;
}

export interface HealthProfile {
  date_of_birth: string | null;
  gender: 'MALE' | 'FEMALE' | 'OTHER';
  blood_group: string;
  height_cm: number | null;
  known_allergies: string;
  emergency_contact_phone: string | null;
}

export interface ClinicDoctor {
  doctor_profile_id: string;
  name: string;
  specialty: string;
  chamber_number: string;
  is_verified: boolean;
  session_days?: string;
  session_hours?: string;
}

export interface AuthTokens {
  access: string;
  refresh: string;
  user: UserProfile;
  /** True when this sign-in cancelled a requested account deletion (T10.100). */
  deletion_cancelled?: boolean;
}

export interface RegisterPayload {
  email?: string;
  full_name: string;
  role: 'PATIENT' | 'DOCTOR' | 'ASSISTANT';
  bmdc_number?: string;
  specialty?: string;
  phone_number: string;
  accept_terms: boolean;
  /** Clinic assistants: the clinic where they work (an administrator then approves the desk). */
  clinic_id?: string;
  gender?: string;
  blood_group?: string;
  date_of_birth?: string;
}

/** sessionStorage key: when a requested account deletion happens, shown on the login page (T10.100). */
export const DELETION_DUE_KEY = 'medivault_deletion_due_at';

export const authApi = {
  requestOtp: async (identifier: string) => {
    const isEmail = identifier.includes('@');
    const payload = isEmail ? { email: identifier } : { phone_number: identifier };
    const { data } = await apiClient.post('/auth/otp/request/', payload);
    return data;
  },

  verifyOtp: async (identifier: string, otpCode: string): Promise<AuthTokens> => {
    const isEmail = identifier.includes('@');
    const payload = isEmail
      ? { email: identifier, otp_code: otpCode }
      : { phone_number: identifier, otp_code: otpCode };
    const { data } = await apiClient.post('/auth/otp/verify/', payload);
    return data.data ? data.data : data;
  },

  /** Account deletion (T10.100): email a confirmation code to the signed-in patient. */
  requestDeletionCode: async (): Promise<void> => {
    await apiClient.post('/auth/delete-account/code/');
  },

  /** Confirm with the emailed code: the account is locked now and deleted after `grace_days`. */
  confirmDeletion: async (otpCode: string): Promise<{ deletion_due_at: string; grace_days: number }> => {
    const { data } = await apiClient.post('/auth/delete-account/', { otp_code: otpCode });
    return data.data;
  },

  register: async (payload: RegisterPayload) => {
    // The new account starts in the language the person is using now.
    const { data } = await apiClient.post('/auth/register/', { preferred_language: getLanguage(), ...payload });
    return data;
  },

  /** Active clinics (name + branch) for assistant sign-up. Public. */
  publicClinics: async (): Promise<Array<{ id: string; name: string; branch: string }>> => {
    const { data } = await apiClient.get('/clinics/public/');
    return data.data || [];
  },

  getProfile: async (): Promise<UserProfile> => {
    const { data } = await apiClient.get('/auth/profile/');
    return data.data ? data.data : data;
  },

  /** PATCH /auth/profile/ — patients: name + health profile; everyone: language. */
  updateProfile: async (
    changes: Partial<HealthProfile> & { full_name?: string; preferred_language?: 'en' | 'bn'; desk_serial?: string },
  ): Promise<UserProfile> => {
    const { data } = await apiClient.patch('/auth/profile/', changes);
    return data.data ? data.data : data;
  },

  /** GET /auth/export/ — the patient's data as a ZIP, saved by the browser. */
  downloadExport: async () => {
    const res = await apiClient.get('/auth/export/', { responseType: 'blob' });
    const url = URL.createObjectURL(res.data as Blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `medivault-export-${new Date().toISOString().slice(0, 10)}.zip`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  },

  /** Record acceptance of the current terms version; returns the updated profile. */
  acceptTerms: async (version: string): Promise<UserProfile> => {
    const { data } = await apiClient.post('/auth/consent/', { version });
    return data.data ? data.data : data;
  },

  logout: async () => {
    const refreshToken = localStorage.getItem('refresh_token');
    if (refreshToken) {
      try {
        await apiClient.post('/auth/logout/', { refresh: refreshToken });
      } catch {
        // Ignore logout errors
      }
    }
    localStorage.removeItem('access_token');
    localStorage.removeItem('refresh_token');
    localStorage.removeItem('user');
  },
};
