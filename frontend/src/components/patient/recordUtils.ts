import { DocumentEntity, MedicalDocument } from '../../api/documents';

export const DOC_TYPES: Array<{ value: MedicalDocument['document_type']; label: string }> = [
  { value: 'PRESCRIPTION', label: 'Prescription' },
  { value: 'LAB_REPORT', label: 'Lab report' },
  { value: 'RADIOLOGY', label: 'Radiology / imaging' },
  { value: 'DISCHARGE', label: 'Discharge summary' },
  { value: 'OTHER', label: 'Other health document' },
];

export const docTypeLabel = (t?: string) =>
  DOC_TYPES.find((d) => d.value === t)?.label || (t === 'DISCHARGE_SUMMARY' ? 'Discharge summary' : 'Health document');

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
  { type: 'MEDICATION', label: 'Medicines', add: 'Add a medicine' },
  { type: 'LAB_TEST', label: 'Test results', add: 'Add a test result' },
  { type: 'DIAGNOSIS', label: 'Diagnoses', add: 'Add a diagnosis' },
  { type: 'ALLERGY', label: 'Allergies', add: 'Add an allergy' },
  { type: 'ADVICE', label: 'Advice & instructions', add: 'Add advice' },
];

export const entityType = (e: DocumentEntity) => e.entity_type || e.category || 'MEDICATION';

export const PROVENANCE_LABEL: Record<string, string> = {
  OCR_EXTRACTED: 'AI-extracted · not reviewed',
  PATIENT_CONFIRMED: 'Checked by you',
  CLINICIAN_AUTHORED: 'Written by a clinician',
};

export const dateSourceNote = (d: MedicalDocument) => {
  switch (d.document_date_source) {
    case 'PATIENT':
      return 'date you entered';
    case 'EXTRACTED':
      return 'date read from the document';
    case 'UPLOAD_DAY':
      return 'upload day — no date found on the document';
    default:
      return 'document date';
  }
};

export const fmtDate = (iso?: string | null) =>
  iso ? new Date(iso.length === 10 ? `${iso}T00:00:00` : iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '—';

export const fmtDateTime = (iso?: string | null) =>
  iso
    ? new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
    : '—';
