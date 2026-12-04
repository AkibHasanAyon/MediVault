import { apiClient } from './client';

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
  specialty?: string;
  clinics?: Array<{ id: string; name: string; branch: string; chamber_number: string }>;
  // Assistant extras
  desk_serial?: string;
  clinic_name?: string;
  clinic_branch?: string;
  clinic_doctors?: ClinicDoctor[];
  /** False until the current Terms of use & Privacy notice is accepted (P03b/P03g). */
  terms_accepted?: boolean;
  terms_version_current?: string;
}

export interface ClinicDoctor {
  doctor_profile_id: string;
  name: string;
  specialty: string;
  chamber_number: string;
  is_verified: boolean;
}

export interface AuthTokens {
  access: string;
  refresh: string;
  user: UserProfile;
}

export interface RegisterPayload {
  email?: string;
  full_name: string;
  role: 'PATIENT' | 'DOCTOR' | 'ASSISTANT';
  bmdc_number?: string;
  specialty?: string;
  phone_number: string;
  accept_terms: boolean;
  gender?: string;
  blood_group?: string;
  date_of_birth?: string;
}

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

  register: async (payload: RegisterPayload) => {
    const { data } = await apiClient.post('/auth/register/', payload);
    return data;
  },

  getProfile: async (): Promise<UserProfile> => {
    const { data } = await apiClient.get('/auth/profile/');
    return data.data ? data.data : data;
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
