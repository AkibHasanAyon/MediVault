/** Human-readable queue states (never show raw enums such as IN_CHAMBER to people). */
export const QUEUE_STATE_LABEL: Record<string, { en: string; bn: string }> = {
  WAITING: { en: 'Waiting', bn: 'অপেক্ষমাণ' },
  CALLED_IN: { en: 'Called in', bn: 'ডাকা হয়েছে' },
  IN_CHAMBER: { en: 'In chamber', bn: 'চেম্বারে' },
  DONE: { en: 'Seen', bn: 'দেখা হয়েছে' },
  SKIPPED: { en: 'Skipped', bn: 'বাদ দেওয়া হয়েছে' },
  NO_SHOW: { en: 'Did not attend', bn: 'উপস্থিত হননি' },
  /** Waiting-room screen only: nobody has been called to this chamber yet. */
  IDLE: { en: 'Chamber free', bn: 'চেম্বার খালি' },
};

export const queueStateLabel = (state: string | null | undefined, lang: 'en' | 'bn' = 'en'): string => {
  if (!state) return '';
  return QUEUE_STATE_LABEL[state]?.[lang] ?? state.replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
};
