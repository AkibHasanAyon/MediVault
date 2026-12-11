import React from 'react';
import { AlertCircle, Inbox, RefreshCw, Bot, BadgeCheck, Stethoscope, User as UserIcon } from 'lucide-react';
import { t, msg } from '../../i18n';

/** Shared loading / empty / error states (Designs/07 Components and States). */

export const LoadingBlock: React.FC<{ label?: string }> = ({ label = 'Loading…' }) => (
  <div role="status" className="flex items-center justify-center gap-2 py-10 text-secondary text-slate-500">
    <RefreshCw className="w-4 h-4 animate-spin text-medivault-primary" />
    <span>{label}</span>
  </div>
);

export const EmptyState: React.FC<{
  title: string;
  description?: string;
  icon?: React.ReactNode;
  action?: React.ReactNode;
}> = ({ title, description, icon, action }) => (
  <div className="p-8 text-center border border-dashed border-slate-200 rounded-card bg-white">
    <div className="w-10 h-10 mx-auto mb-3 rounded-xl bg-slate-100 flex items-center justify-center text-slate-500">
      {icon || <Inbox className="w-5 h-5" />}
    </div>
    <p className="text-card-title text-slate-900">{title}</p>
    {description && <p className="text-secondary text-slate-500 mt-1 max-w-md mx-auto">{description}</p>}
    {action && <div className="mt-4">{action}</div>}
  </div>
);

export const ErrorRetry: React.FC<{
  message: string;
  onRetry?: () => void;
  retrying?: boolean;
}> = ({ message, onRetry, retrying }) => (
  <div role="alert" className="p-4 rounded-card border border-rose-200 bg-rose-50 text-rose-900 flex flex-wrap items-start justify-between gap-3">
    <span className="flex items-start gap-2 text-secondary">
      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
      <span className="whitespace-pre-line">{message}</span>
    </span>
    {onRetry && (
      <button
        onClick={onRetry}
        disabled={retrying}
        className="px-3 py-1.5 rounded-lg bg-white border border-rose-300 text-rose-800 text-label hover:bg-rose-100 disabled:opacity-50"
      >
        {retrying ? t('Retrying…') : t('Try again')}
      </button>
    )}
  </div>
);

export type Provenance = 'AI_UNVERIFIED' | 'AI_EXTRACTED' | 'USER_CONFIRMED' | 'CLINICIAN_AUTHORED' | 'PATIENT_ENTERED';

const PROVENANCE: Record<Provenance, { label: string; cls: string; Icon: React.FC<{ className?: string }> }> = {
  AI_UNVERIFIED: { label: msg('AI-extracted • unverified'), cls: 'bg-amber-50 text-amber-800 border-amber-200', Icon: Bot },
  AI_EXTRACTED: { label: msg('AI-extracted'), cls: 'bg-teal-50 text-teal-800 border-teal-200', Icon: Bot },
  USER_CONFIRMED: { label: msg('User-confirmed'), cls: 'bg-emerald-50 text-emerald-800 border-emerald-200', Icon: BadgeCheck },
  CLINICIAN_AUTHORED: { label: msg('Clinician-authored'), cls: 'bg-sky-50 text-sky-800 border-sky-200', Icon: Stethoscope },
  PATIENT_ENTERED: { label: msg('Patient-entered'), cls: 'bg-slate-100 text-slate-700 border-slate-200', Icon: UserIcon },
};

/** "Provenance is visible": the source label travels with the content (Designs/00, 01). */
export const ProvenanceBadge: React.FC<{ kind: Provenance }> = ({ kind }) => {
  const p = PROVENANCE[kind];
  return (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-caption font-semibold ${p.cls}`}>
      <p.Icon className="w-3 h-3" />
      {t(p.label)}
    </span>
  );
};

/** Map backend medication provenance/review status to a badge. */
export const medicationProvenance = (provenance?: string, reviewStatus?: string): Provenance => {
  if (provenance === 'CLINICIAN_AUTHORED') return 'CLINICIAN_AUTHORED';
  if (provenance === 'OCR_EXTRACTED') return reviewStatus === 'CONFIRMED' ? 'USER_CONFIRMED' : 'AI_UNVERIFIED';
  return 'PATIENT_ENTERED';
};
