import { apiClient } from './client';

export interface FamilyMember {
  id: string;
  full_name: string;
  relationship: 'PARENT' | 'SPOUSE' | 'CHILD' | 'SIBLING' | 'OTHER';
  date_of_birth: string | null;
  gender: 'MALE' | 'FEMALE' | 'OTHER';
  blood_group: string;
  known_allergies: string;
  created_at: string;
}

export type FamilyMemberInput = Omit<FamilyMember, 'id' | 'created_at'>;

export const familyApi = {
  list: async (): Promise<FamilyMember[]> => {
    const { data } = await apiClient.get('/patients/family-members/');
    return data?.results || data?.data || data || [];
  },
  create: async (body: Partial<FamilyMemberInput>): Promise<FamilyMember> => {
    const { data } = await apiClient.post('/patients/family-members/', body);
    return data;
  },
  update: async (id: string, body: Partial<FamilyMemberInput>): Promise<FamilyMember> => {
    const { data } = await apiClient.patch(`/patients/family-members/${id}/`, body);
    return data;
  },
  /** 409 PROFILE_HAS_RECORDS when the profile still has health records. */
  remove: async (id: string) => {
    await apiClient.delete(`/patients/family-members/${id}/`);
  },
};
