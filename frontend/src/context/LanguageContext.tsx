import React, { createContext, useContext, useState, useEffect, useRef } from 'react';
import { useAuth } from './AuthContext';
import { apiClient } from '../api/client';
import { t, getLanguage, setCurrentLanguage, loadDictionary, type Language } from '../i18n';

interface LanguageContextType {
  language: Language;
  toggleLanguage: () => void;
  setLanguage: (lang: Language) => void;
  t: typeof t;
}

const LanguageContext = createContext<LanguageContextType | undefined>(undefined);

// A language picked while signed out, kept for this browser tab until the next sign-in.
const SIGNED_OUT_CHOICE = 'medivault_lang_signed_out';

function rememberSignedOutChoice(lang: Language): void {
  try {
    sessionStorage.setItem(SIGNED_OUT_CHOICE, lang);
  } catch {
    /* storage unavailable: the account's language will be used at sign-in */
  }
}

function takeSignedOutChoice(): Language | null {
  try {
    const v = sessionStorage.getItem(SIGNED_OUT_CHOICE);
    sessionStorage.removeItem(SIGNED_OUT_CHOICE);
    return v === 'en' || v === 'bn' ? v : null;
  } catch {
    return null;
  }
}

export const LanguageProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user } = useAuth();
  const [language, setLanguageState] = useState<Language>(getLanguage);

  // Tell assistive tech and the browser which language the page is in.
  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  // On sign-in, use the account's saved language — unless the person picked a language on this
  // device while signed out (e.g. on the sign-in page): that fresh choice wins and is saved to the
  // account. Restoring a session on page load is not a sign-in and changes nothing.
  const signedInAs = useRef<string | null>(user?.id ?? null);
  useEffect(() => {
    const id = user?.id ?? null;
    const previous = signedInAs.current;
    signedInAs.current = id;
    if (!user || !id || id === previous) return;
    const chosen = takeSignedOutChoice();
    const saved = user.preferred_language;
    if (chosen) {
      if (saved !== chosen) apiClient.patch('/auth/profile/', { preferred_language: chosen }).catch(() => undefined);
    } else if ((saved === 'en' || saved === 'bn') && saved !== language) {
      loadDictionary(saved).then((ok) => {
        if (!ok) return;
        setCurrentLanguage(saved);
        setLanguageState(saved);
      });
    }
    // Only a change of signed-in account matters here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  const setLanguage = (lang: Language) => {
    // Bangla's dictionary is a separate download; switch once it has arrived. If it cannot be
    // fetched (offline), stay as we are rather than show a half-switched page.
    loadDictionary(lang).then((ok) => {
      if (!ok) return;
      setCurrentLanguage(lang);
      setLanguageState(lang);
      if (!user) {
        rememberSignedOutChoice(lang);
      } else if (lang !== language) {
        // Best effort: the local choice applies immediately even if saving fails.
        apiClient.patch('/auth/profile/', { preferred_language: lang }).catch(() => undefined);
      }
    });
  };

  const toggleLanguage = () => setLanguage(language === 'en' ? 'bn' : 'en');

  return (
    <LanguageContext.Provider value={{ language, toggleLanguage, setLanguage, t }}>
      {/* t() reads the current language directly, so re-render everything below on a change. */}
      <React.Fragment key={language}>{children}</React.Fragment>
    </LanguageContext.Provider>
  );
};

export const useLanguage = () => {
  const context = useContext(LanguageContext);
  if (!context) {
    throw new Error('useLanguage must be used within a LanguageProvider');
  }
  return context;
};
