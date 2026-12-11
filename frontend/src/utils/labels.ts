/** Display labels for values the server sends in English (enums and stored defaults). */
import { t, msg } from '../i18n';

const RELATIONSHIP: Record<string, string> = {
  CHILD: msg('child'),
  PARENT: msg('parent'),
  SPOUSE: msg('spouse'),
  SIBLING: msg('sibling'),
  OTHER: msg('other'),
};

const GENDER: Record<string, string> = { MALE: msg('male'), FEMALE: msg('female'), OTHER: msg('other') };

/** Lower-case gender for summary lines such as "42 years · male". */
export const genderLabel = (gender: string): string => t(GENDER[gender] ?? gender.toLowerCase());

/** Lower-case relationship for "Ayesha Ahmed (child)". */
export const relationshipLabel = (relationship: string): string =>
  t(RELATIONSHIP[relationship] ?? relationship.toLowerCase());

/** Relationship at the start of a line: "Child on Rahim's account". */
export const relationshipTitle = (relationship: string): string => {
  const s = relationshipLabel(relationship);
  return s.charAt(0).toUpperCase() + s.slice(1);
};

/** The server stores this text when no allergies were entered. Compare against it; never translate it. */
export const NONE_REPORTED = 'None reported';

export const displayAllergies = (value?: string | null): string =>
  !value || value === NONE_REPORTED ? t('None reported') : value;

const WEEKDAY: Record<string, string> = {
  Sun: msg('Sun'), Mon: msg('Mon'), Tue: msg('Tue'), Wed: msg('Wed'), Thu: msg('Thu'), Fri: msg('Fri'), Sat: msg('Sat'),
};

/** Chamber days are free text typed by the administrator ("Sat, Mon, Wed"); translate the day names in it. */
export const weekdaysLabel = (days: string): string => days.replace(/\b(Sun|Mon|Tue|Wed|Thu|Fri|Sat)\b/g, (d) => t(WEEKDAY[d]));

/** Dose slot names from the server's schedule builder (apps/medications/services/schedule_builder.py). */
export const DOSE_SLOT_LABELS = [msg('Daily'), msg('Daily Dose'), msg('Morning Dose'), msg('Noon Dose'), msg('Evening Dose'), msg('Night Dose'), msg('Custom Dose')];

/**
 * A reminder's stored name, shown in the chosen language: the schedule builder's slot names, "Custom Dose",
 * and "Dose at 08:00" (made when the patient picks their own times). Anything else is shown as stored.
 */
export const doseSlotLabel = (label?: string | null): string => {
  if (!label) return t('Daily');
  const at = /^Dose at (\d{1,2}:\d{2})$/.exec(label);
  return at ? t('Dose at {0}', at[1]) : t(label);
};
