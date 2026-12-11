
import { msg, t } from '../i18n';
/**
 * Turn an axios/DRF error into a human-readable message.
 *
 * Handles the shapes the MediVault API returns:
 *   { error: "..." } | { message: "..." } | { detail: "..." }
 *   { field: ["msg"], other: ["msg"] }                      (serializer errors)
 *   { medications: [{ frequency: ["msg"] }, {}] }           (nested list serializers)
 */
const FIELD_LABELS: Record<string, string> = {
  non_field_errors: '',
  clinical_override_notes: msg('Override note'),
  follow_up_date: msg('Follow-up date'),
  skip_reason: msg('Skip reason'),
};

const humanise = (field: string) =>
  field in FIELD_LABELS ? t(FIELD_LABELS[field]) : field.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());

const flatten = (value: unknown, prefix = ''): string[] => {
  if (value == null) return [];
  if (typeof value === 'string') return [prefix ? `${prefix}: ${value}` : value];
  if (Array.isArray(value)) {
    return value.flatMap((item, idx) =>
      typeof item === 'object' && item !== null && !Array.isArray(item)
        ? flatten(item, prefix ? `${prefix} #${idx + 1}` : `#${idx + 1}`)
        : flatten(item, prefix),
    );
  }
  if (typeof value === 'object') {
    return Object.entries(value as Record<string, unknown>).flatMap(([k, v]) => {
      const label = humanise(k);
      return flatten(v, [prefix, label].filter(Boolean).join(' › '));
    });
  }
  return [String(value)];
};

/** The parts of a DRF error body the screens read. */
export interface ApiErrorBody {
  code?: string;
  message?: string;
  error?: string;
  errors?: Record<string, string[]>;
  [key: string]: unknown;
}

/** HTTP status and JSON body of a failed request; an empty body when there is none (network error, HTML page). */
export function apiErrorInfo(err: unknown): { status?: number; body: ApiErrorBody } {
  const res = (err as { response?: { status?: number; data?: unknown } } | null)?.response;
  const data = res?.data;
  return { status: res?.status, body: data && typeof data === 'object' && !Array.isArray(data) ? (data as ApiErrorBody) : {} };
}

export function getApiErrorMessage(err: unknown, fallback = t('Something went wrong. Please try again.')): string {
  const anyErr = err as { response?: { data?: unknown; status?: number }; message?: string };
  const data = anyErr?.response?.data;
  if (!anyErr?.response) {
    return t('Cannot reach the MediVault server. Check your connection and try again.');
  }
  if (data && typeof data === 'object' && !Array.isArray(data)) {
    const d = data as Record<string, unknown>;
    for (const key of ['error', 'message', 'detail']) {
      if (typeof d[key] === 'string' && d[key]) return d[key] as string;
    }
    const lines = flatten(Object.fromEntries(Object.entries(d).filter(([k]) => !['success', 'code'].includes(k))));
    if (lines.length) return lines.join('\n');
  }
  if (typeof data === 'string' && data && !data.trimStart().startsWith('<')) return data;
  return fallback;
}
