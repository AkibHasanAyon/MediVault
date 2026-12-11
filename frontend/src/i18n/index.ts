/**
 * Translation (T10.26). The English text is the key:
 *
 *   t('Save reading')                    → "রিডিং সংরক্ষণ করুন" in Bangla, the English text otherwise
 *   t('Ordered {0} by {1}', date, name)  → placeholders, so Bangla can use its own word order
 *   msg('Waiting for result')            → marks a string defined outside a component (module level)
 *                                          for the checker; translate it where it is shown: t(label)
 *
 * Anything without a Bangla entry falls back to English. `npm run i18n:check` lists the missing
 * entries and checks that every translation keeps the same {n} placeholders.
 *
 * Dictionaries live in ./bn/*.json, one per area. They are a separate download, fetched only when
 * Bangla is chosen (loadDictionary), so English users never load them. Numbers, units, phone numbers,
 * tokens and dates keep Western digits in both languages (dates use Bangla month names).
 */
export type Language = 'en' | 'bn';

let BN: Record<string, string> | null = null;
let pending: Promise<void> | null = null;

/**
 * Makes sure the dictionary for `language` is loaded. Resolves false when it could not be fetched
 * (offline right after a deploy, say): the UI then stays in English rather than failing.
 */
export function loadDictionary(language: Language): Promise<boolean> {
  if (language !== 'bn' || BN) return Promise.resolve(true);
  pending ||= import('./bn').then((m) => {
    BN = m.default;
  });
  return pending.then(
    () => true,
    () => {
      pending = null;
      return false;
    },
  );
}

const STORAGE_KEY = 'medivault_lang';

function initialLanguage(): Language {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'bn' ? 'bn' : 'en';
  } catch {
    return 'en';
  }
}

let current: Language = initialLanguage();

/** Set by LanguageProvider; the app re-renders below it when this changes. */
export function setCurrentLanguage(language: Language, persist = true): void {
  current = language;
  if (!persist) return;
  try {
    localStorage.setItem(STORAGE_KEY, language);
  } catch {
    /* storage unavailable: the choice lasts for this page only */
  }
}

export function getLanguage(): Language {
  return current;
}

type Arg = string | number | null | undefined;

export function t(text: string, ...args: Arg[]): string {
  const out = current === 'bn' && BN ? BN[text] ?? text : text;
  if (!args.length) return out;
  return out.replace(/\{(\d+)\}/g, (_, i: string) => {
    const v = args[Number(i)];
    return v == null ? '' : String(v);
  });
}

/**
 * English plural suffix for a count: pl(1) → '', pl(3) → 's'. Bangla nouns do not change with the
 * count, so it is always '' there; the Bangla text keeps the placeholder where English has it.
 */
export function pl(n: number | null | undefined, suffix = 's'): string {
  return current === 'bn' || n === 1 ? '' : suffix;
}

/** Identity marker for strings defined outside components; show them with t(value). */
export const msg = (text: string): string => text;

/** Locale for dates and times: Bangla month names with Western digits, or day-month-year English. */
export function dateLocale(): string {
  return current === 'bn' ? 'bn-BD-u-nu-latn' : 'en-GB';
}
