import { DocumentEntity, MedicalDocument } from '../../api/documents';
import { entityType } from './recordUtils';

/**
 * Compare two lab reports (T10.101, design P19a). Pure helpers so the page stays simple.
 *
 * Rules (kept deliberately conservative):
 * - Tests are matched by name, ignoring case, punctuation, word order, "serum"/"plasma", and a few
 *   common short forms (FBS, HbA1c, SGPT…). Anything else that does not match is listed as
 *   "only in one report" rather than guessed.
 * - Units are never converted. A difference is shown only when both values are plain numbers in
 *   the same unit.
 * - Direction is "higher / lower / no change" only; whether a change is good or bad is for the doctor.
 */

/** A report can be compared once it has been read and has at least one test result. */
export const labTests = (d: MedicalDocument): DocumentEntity[] =>
  (d.extracted_entities || []).filter((e) => entityType(e) === 'LAB_TEST' && (e.entity_name || '').trim());

export const isComparable = (d: MedicalDocument) => d.processing_status === 'COMPLETED' && labTests(d).length > 0;

/** Older report first (document date, then upload time). */
export const byDocumentDate = (a: MedicalDocument, b: MedicalDocument) =>
  (a.document_date || '').localeCompare(b.document_date || '') || (a.created_at || '').localeCompare(b.created_at || '');

const FILLER = new Set(['serum', 's', 'plasma', 'level', 'levels', 'the', 'of', 'test', 'value']);

const ALIASES: Record<string, string> = {
  'hba1c': 'hba1c',
  'hb a1c': 'hba1c',
  'a1c': 'hba1c',
  'glycated haemoglobin': 'hba1c',
  'glycated hemoglobin': 'hba1c',
  'glycosylated haemoglobin': 'hba1c',
  'glycosylated hemoglobin': 'hba1c',
  'fbs': 'fasting glucose',
  'fasting blood sugar': 'fasting glucose',
  'fasting blood glucose': 'fasting glucose',
  'fasting sugar': 'fasting glucose',
  'rbs': 'random glucose',
  'random blood sugar': 'random glucose',
  'random blood glucose': 'random glucose',
  'tg': 'triglycerides',
  'triglyceride': 'triglycerides',
  'tc': 'cholesterol total',
  'cholesterol': 'cholesterol total',
  'hdl': 'hdl',
  'hdl c': 'hdl',
  'hdl cholesterol': 'hdl',
  'ldl': 'ldl',
  'ldl c': 'ldl',
  'ldl cholesterol': 'ldl',
  'cholesterol hdl': 'hdl',
  'cholesterol ldl': 'ldl',
  'blood fasting sugar': 'fasting glucose',
  'blood fasting glucose': 'fasting glucose',
  'blood random sugar': 'random glucose',
  'blood random glucose': 'random glucose',
  'hb': 'hemoglobin',
  'haemoglobin': 'hemoglobin',
  'sgpt': 'alt',
  'alanine aminotransferase': 'alt',
  'sgot': 'ast',
  'aspartate aminotransferase': 'ast',
};

/** The key two test names must share to be compared, e.g. "Cholesterol, Total" = "Total cholesterol". */
export function testKey(name: string): string {
  const words = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .split(' ')
    .filter((w) => w && !FILLER.has(w));
  const sorted = [...words].sort().join(' ');
  return ALIASES[words.join(' ')] ?? ALIASES[sorted] ?? sorted;
}

const normUnit = (u: string) =>
  u.toLowerCase().replace(/\s+/g, '').replace(/[µμ]/g, 'u').replace(/litre|liter/g, 'l');

const normRange = (r: string) => r.toLowerCase().replace(/[–—]/g, '-').replace(/\s+/g, ' ').trim();

export interface LabValue {
  name: string;
  /** As written in the report (value without the unit when the unit is separate). */
  text: string;
  number: number | null;
  /** Decimal places written, so differences are shown to the same precision. */
  decimals: number;
  unit: string;
  range: string;
  abnormal: boolean;
}

export function labValue(e: DocumentEntity): LabValue {
  const raw = (e.entity_value || '').trim();
  let unit = (e.unit || '').trim();
  // "5.4" or "5.4 mmol/L" or "1,200": a plain number, optionally followed by its unit.
  const m = raw.replace(/(\d),(?=\d{3}\b)/g, '$1').match(/^(-?\d+(?:\.(\d+))?)(?:\s*([a-zA-Zµμ%/][^\d]*))?$/);
  if (m && !unit && m[3]) unit = m[3].trim();
  return {
    name: (e.entity_name || '').trim(),
    text: m && m[3] && normUnit(m[3]) === normUnit(unit) ? m[1] : raw,
    number: m ? Number(m[1]) : null,
    decimals: m && m[2] ? m[2].length : 0,
    unit,
    range: (e.reference_range || '').trim(),
    abnormal: Boolean(e.is_abnormal),
  };
}

export type RowStatus = 'compared' | 'units-differ' | 'not-a-number';

export interface CompareRow {
  key: string;
  name: string;
  older: LabValue;
  newer: LabValue;
  status: RowStatus;
  /** newer − older, when status is 'compared'. */
  difference: number | null;
  decimals: number;
  direction: 'higher' | 'lower' | 'same' | null;
  /** Both reports give a range and they are not the same. */
  rangesDiffer: boolean;
}

export interface Comparison {
  rows: CompareRow[];
  onlyOlder: LabValue[];
  onlyNewer: LabValue[];
}

const indexTests = (d: MedicalDocument) => {
  const map = new Map<string, LabValue>();
  for (const e of labTests(d)) {
    const key = testKey(e.entity_name || '');
    if (key && !map.has(key)) map.set(key, labValue(e));
  }
  return map;
};

export function compareReports(older: MedicalDocument, newer: MedicalDocument): Comparison {
  const a = indexTests(older);
  const b = indexTests(newer);
  const rows: CompareRow[] = [];
  for (const [key, o] of a) {
    const n = b.get(key);
    if (!n) continue;
    const decimals = Math.max(o.decimals, n.decimals);
    let status: RowStatus = 'compared';
    if (o.number === null || n.number === null) status = 'not-a-number';
    else if (normUnit(o.unit) !== normUnit(n.unit)) status = 'units-differ';
    let difference: number | null = null;
    let direction: CompareRow['direction'] = null;
    if (status === 'compared') {
      const f = 10 ** decimals;
      difference = Math.round(((n.number as number) - (o.number as number)) * f) / f;
      direction = difference > 0 ? 'higher' : difference < 0 ? 'lower' : 'same';
    }
    rows.push({
      key,
      name: n.name || o.name,
      older: o,
      newer: n,
      status,
      difference,
      decimals,
      direction,
      rangesDiffer: Boolean(o.range && n.range && normRange(o.range) !== normRange(n.range)),
    });
  }
  rows.sort((x, y) => x.name.localeCompare(y.name));
  const onlyOlder = [...a].filter(([k]) => !b.has(k)).map(([, v]) => v);
  const onlyNewer = [...b].filter(([k]) => !a.has(k)).map(([, v]) => v);
  return { rows, onlyOlder, onlyNewer };
}

/** "+0.4" / "−0.3" / "0" with the same decimals as the values. */
export const signed = (n: number, decimals: number) =>
  `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toFixed(decimals)}`;
