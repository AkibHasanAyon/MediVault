/**
 * Which person a patient is currently viewing: the account holder (null) or one family profile.
 *
 * Patient-scoped API calls (vitals, alerts, medicines, records, uploads, QR pass) read this so
 * every screen shows and records data for the selected person (PRD FAM-1..5). The backend
 * defaults to the account holder's own records when no family_member_id is sent.
 */
let activeFamilyMemberId: string | null = null;

export const getActiveFamilyMemberId = () => activeFamilyMemberId;
export const setActiveFamilyMemberId = (id: string | null) => {
  activeFamilyMemberId = id;
};

/** `?family_member_id=…` / `&family_member_id=…` for the active profile, or '' for the account holder. */
export const profileQuery = (prefix: '?' | '&' = '?') =>
  activeFamilyMemberId ? `${prefix}family_member_id=${encodeURIComponent(activeFamilyMemberId)}` : '';

/** Body fields that file a new record under the active profile. */
export const profileBody = (field: 'family_member' | 'family_member_id' = 'family_member') =>
  activeFamilyMemberId ? { [field]: activeFamilyMemberId } : {};
