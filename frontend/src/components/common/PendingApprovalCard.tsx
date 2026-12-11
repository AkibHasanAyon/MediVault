import React, { useState } from 'react';
import { ShieldAlert, RefreshCw } from 'lucide-react';
import { authApi } from '../../api/auth';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { NOTIFICATIONS_REFRESH_EVENT } from './NotificationBell';
import { t } from '../../i18n';

/**
 * Shown to doctors and clinic assistants until a MediVault administrator approves them (T10.52).
 * "Check again" re-reads the profile, so an approval shows without signing out.
 */
export const PendingApprovalCard: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => {
  const { user, updateUser } = useAuth();
  const { showToast } = useToast();
  const [checking, setChecking] = useState(false);

  const check = async () => {
    setChecking(true);
    try {
      const profile = await authApi.getProfile();
      updateUser({ ...user, ...profile });
      const approved = profile.role === 'DOCTOR' ? profile.is_verified_practitioner : profile.desk_active;
      if (approved) window.dispatchEvent(new Event(NOTIFICATIONS_REFRESH_EVENT));
      showToast(approved ? t('Your account is approved.') : t('Still waiting for approval.'), approved ? 'success' : 'info');
    } catch {
      showToast(t('Could not check right now. Try again shortly.'), 'error');
    } finally {
      setChecking(false);
    }
  };

  return (
    <section className="bg-white rounded-card border border-amber-200 p-6 flex items-start gap-3" aria-live="polite">
      <ShieldAlert className="w-6 h-6 text-amber-600 shrink-0" />
      <div className="space-y-2">
        <h2 className="text-card-title text-slate-900">{title}</h2>
        <div className="text-secondary text-slate-600 space-y-1">{children}</div>
        <button
          type="button"
          onClick={check}
          disabled={checking}
          className="inline-flex items-center gap-2 px-4 min-h-touch rounded-xl border border-slate-300 text-label text-slate-800 hover:bg-slate-50 disabled:opacity-60"
        >
          <RefreshCw className={`w-4 h-4 ${checking ? 'animate-spin' : ''}`} /> {checking ? t('Checking…') : t('Check again')}
        </button>
      </div>
    </section>
  );
};
