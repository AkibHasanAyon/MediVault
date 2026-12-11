import React, { useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { authApi } from '../../api/auth';
import { getApiErrorMessage } from '../../utils/apiError';
import { LogoutDialog } from './LogoutDialog';
import { t } from '../../i18n';

/**
 * Accounts that have not accepted the current Terms & Privacy notice (older accounts, or after a
 * version change) must accept before using the app (design P03g, PRD AUTH-1).
 */
export const ConsentGate: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, updateUser } = useAuth();
  const [checked, setChecked] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmLogout, setConfirmLogout] = useState(false);

  if (!user || user.terms_accepted !== false) return <>{children}</>;

  const accept = async () => {
    setSaving(true);
    setError(null);
    try {
      const profile = await authApi.acceptTerms(user.terms_version_current || '');
      updateUser({ ...user, ...profile });
    } catch (err) {
      setError(getApiErrorMessage(err, t('Could not save your answer. Please try again.')));
    } finally {
      setSaving(false);
    }
  };

  return (
    <main className="flex-1 flex items-start justify-center px-4 py-10">
      <section className="w-full max-w-lg bg-white rounded-card border border-slate-200 p-6 space-y-4" aria-labelledby="consent-title">
        <div className="flex items-center gap-3">
          <ShieldCheck className="w-7 h-7 text-medivault-primary shrink-0" />
          <h1 id="consent-title" className="text-section text-slate-900">
            {t('Please review our Terms & Privacy notice')}
          </h1>
        </div>
        <p className="text-body text-slate-700">
          {t('Before you continue, read how MediVault stores your health information, who can see it, and how AI is used.{0}', user.terms_version_current ? t(' (Version {0})', user.terms_version_current) : '')}
        </p>
        <a href="/terms" target="_blank" rel="noreferrer" className="inline-block text-label text-medivault-primaryDark hover:underline">
          {t('Read the Terms of use & Privacy notice (opens in a new tab)')}
        </a>
        <label className="flex items-start gap-3 p-3 rounded-xl border border-slate-200 cursor-pointer">
          <input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} className="mt-1 w-5 h-5 accent-teal-700" />
          <span className="text-body text-slate-800">{t('I have read and accept the Terms of use and Privacy notice.')}</span>
        </label>
        {error && <p className="text-secondary text-rose-700" role="alert">{error}</p>}
        <div className="flex flex-wrap gap-3 justify-end">
          <button type="button" onClick={() => setConfirmLogout(true)} className="px-4 min-h-touch rounded-xl border border-slate-300 text-label text-slate-700 hover:bg-slate-50">
            {t('Sign out')}
          </button>
          <button
            type="button"
            disabled={!checked || saving}
            onClick={accept}
            className="px-5 min-h-touch rounded-xl bg-medivault-primary text-white text-label hover:bg-medivault-primaryDark disabled:bg-medivault-disabled disabled:text-medivault-disabledText"
          >
            {saving ? t('Saving…') : t('Accept and continue')}
          </button>
        </div>
      </section>
      <LogoutDialog isOpen={confirmLogout} onClose={() => setConfirmLogout(false)} />
    </main>
  );
};
