import { DocumentEntity, MedicalDocument } from '../../api/documents';

import { msg, t, dateLocale } from '../../i18n';
export const DOC_TYPES: Array<{ value: MedicalDocument['document_type']; label: string }> = [
  { value: 'PRESCRIPTION', label: msg('Prescription') },
  { value: 'LAB_REPORT', label: msg('Lab report') },
  { value: 'RADIOLOGY', label: msg('Radiology / imaging') },
  { value: 'DISCHARGE', label: msg('Discharge summary') },
  { value: 'OTHER', label: msg('Other health document') },
];

export const docTypeLabel = (type?: string) =>
  t(DOC_TYPES.find((d) => d.value === type)?.label || (type === 'DISCHARGE_SUMMARY' ? 'Discharge summary' : 'Health document'));

export const isProcessing = (d: Pick<MedicalDocument, 'processing_status'>) =>
  d.processing_status === 'PENDING' || d.processing_status === 'PROCESSING_OCR' || d.processing_status === 'EXTRACTING_AI';

export const isConfirmed = (d: MedicalDocument) => Boolean(d.user_confirmed || d.is_patient_confirmed);

/** PRD: AI extractions below 80% confidence are routed to the patient for a closer check. */
export const LOW_CONFIDENCE = 0.8;
export const confidenceOf = (e: DocumentEntity): number | null => {
  const n = e.confidence_score == null ? null : Number(e.confidence_score);
  return n !== null && Number.isFinite(n) ? n : null;
};
export const isLowConfidence = (e: DocumentEntity, doc: MedicalDocument) => {
  if (isConfirmed(doc) || e.provenance === 'PATIENT_CONFIRMED' || e.provenance === 'CLINICIAN_AUTHORED') return false;
  const c = confidenceOf(e);
  return c !== null && c < LOW_CONFIDENCE;
};

export const ENTITY_GROUPS: Array<{ type: string; label: string; add: string }> = [
  { type: 'MEDICATION', label: msg('Medicines'), add: msg('Add a medicine') },
  { type: 'LAB_TEST', label: msg('Test results'), add: msg('Add a test result') },
  { type: 'DIAGNOSIS', label: msg('Diagnoses'), add: msg('Add a diagnosis') },
  { type: 'ALLERGY', label: msg('Allergies'), add: msg('Add an allergy') },
  { type: 'ADVICE', label: msg('Advice & instructions'), add: msg('Add advice') },
];

/** Display name of an entity's group, e.g. "Test results" for LAB_TEST. */
export const entityGroupLabel = (type?: string) => t(ENTITY_GROUPS.find((g) => g.type === type)?.label || 'Other findings');

export const entityType = (e: DocumentEntity) => e.entity_type || e.category || 'MEDICATION';

export const PROVENANCE_LABEL: Record<string, string> = {
  OCR_EXTRACTED: msg('AI-extracted · not reviewed'),
  PATIENT_CONFIRMED: msg('Checked by you'),
  CLINICIAN_AUTHORED: msg('Written by a clinician'),
};

export const dateSourceNote = (d: MedicalDocument) => {
  switch (d.document_date_source) {
    case 'PATIENT':
      return t('date you entered');
    case 'EXTRACTED':
      return t('date read from the document');
    case 'UPLOAD_DAY':
      return t('upload day — no date found on the document');
    default:
      return t('document date');
  }
};

export const fmtDate = (iso?: string | null) =>
  iso ? new Date(iso.length === 10 ? `${iso}T00:00:00` : iso).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short', year: 'numeric' }) : '—';

export const fmtDateTime = (iso?: string | null) =>
  iso
    ? new Date(iso).toLocaleString(dateLocale(), { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
    : '—';
