import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { LogOut, Globe, User as UserIcon, ShieldCheck, Siren, Clock, ChevronRight, Lock, LifeBuoy, History } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import { useToast } from '../../context/ToastContext';
import { LogoutDialog } from '../../components/common/LogoutDialog';
import { ConfirmDialog } from '../../components/common/ConfirmDialog';
import { ErrorRetry, LoadingBlock } from '../../components/common/States';
import { DeskSettings } from '../../components/assistant/DeskSettings';
import { sharingApi, ActiveShare } from '../../api/sharing';
import { getApiErrorMessage } from '../../utils/apiError';
import { t, msg, dateLocale } from '../../i18n';
import { displayAllergies } from '../../utils/labels';

const ROLE_LABEL: Record<string, string> = {
  PATIENT: msg('Patient'),
  DOCTOR: msg('Doctor'),
  ASSISTANT: msg('Clinic assistant'),
  ADMIN: msg('Administrator'),
};

/** "More" for every role (Designs P34, D14, A09): profile, language, sharing, emergency note, logout. */
export const MorePage: React.FC = () => {
  const { user } = useAuth();
  const { language, setLanguage } = useLanguage();
  const { showToast } = useToast();
  const [logoutOpen, setLogoutOpen] = useState(false);
  const [shares, setShares] = useState<ActiveShare[] | null>(null);
  const [sharesError, setSharesError] = useState<string | null>(null);
  const [revoking, setRevoking] = useState<ActiveShare | null>(null);
  const [busy, setBusy] = useState(false);
  const isPatient = user?.role === 'PATIENT';
  const base = user?.role === 'DOCTOR' ? '/doctor' : isPatient ? '/patient' : '/assistant';

  const loadShares = useCallback(async () => {
    try {
      setShares(await sharingApi.listActiveShares());
      setSharesError(null);
    } catch (err) {
      setSharesError(getApiErrorMessage(err, t('Active sharing could not be loaded.')));
    }
  }, []);

  useEffect(() => {
    if (isPatient) loadShares();
  }, [isPatient, loadShares]);

  const revoke = async () => {
    if (!revoking) return;
    setBusy(true);
    try {
      await sharingApi.revokeQR(revoking.id);
      showToast(t('Access revoked. The doctor can no longer open your records with that pass.'));
      setRevoking(null);
      await loadShares();
    } catch (err) {
      showToast(getApiErrorMessage(err, t('Revoking failed. Please try again.')), 'error');
    } finally {
      setBusy(false);
    }
  };

  const details: Array<[string, string | undefined | null]> = [
    [t('Name'), user?.full_name],
    [t('Role'), t(ROLE_LABEL[user?.role || ''] || user?.role || '')],
    [t('Mobile'), user?.phone_number],
    [t('Email'), user?.email],
    ...(user?.role === 'PATIENT' && user.health_profile
      ? ([
          [t('Blood group'), user.health_profile.blood_group === 'UNKNOWN' ? t('Not known') : user.health_profile.blood_group],
          [t('Allergies'), displayAllergies(user.health_profile.known_allergies)],
          [t('Emergency contact'), user.health_profile.emergency_contact_phone || t('Not added')],
        ] as Array<[string, string]>)
      : []),
    ...(user?.role === 'DOCTOR'
      ? ([
          [t('BM&DC registration'), user?.bmdc_number || t('Not on file')],
          [t('Verification'), user?.is_verified_practitioner ? t('Verified') : t('Pending')],
          [t('Chambers'), (user?.clinics || []).map((c) => `${c.name}${c.branch ? `, ${c.branch}` : ''}`).join('; ') || t('None')],
        ] as Array<[string, string]>)
      : []),
    ...(user?.role === 'ASSISTANT' || user?.role === 'ADMIN'
      ? ([
          [t('Clinic'), user?.clinic_name ? `${user.clinic_name}${user.clinic_branch ? `, ${user.clinic_branch}` : ''}` : t('None')],
          [t('Desk'), user?.desk_serial || '—'],
        ] as Array<[string, string]>)
      : []),
  ];

  return (
    <main className="flex-1 max-w-3xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-5">
      <h1 className="text-page-title text-slate-900">{t('Account & settings')}</h1>

      <section className="bg-white rounded-card border border-slate-200 p-5">
        <h2 className="text-card-title text-slate-900 flex items-center gap-2 mb-3">
          <UserIcon className="w-5 h-5 text-medivault-primary" /> {t('Profile')}
        </h2>
        <dl className="grid grid-cols-1 sm:grid-cols-[180px_1fr] gap-x-4 gap-y-2 text-body">
          {details.map(([k, v]) => (
            <React.Fragment key={k}>
              <dt className="text-slate-500">{k}</dt>
              <dd className="text-slate-900 font-medium break-words">{v || '—'}</dd>
            </React.Fragment>
          ))}
        </dl>
        {isPatient && (
          <Link to="/patient/profile" className="mt-3 inline-flex items-center gap-1 text-label text-medivault-primaryDark hover:underline">
            {t('Edit profile')} <ChevronRight className="w-4 h-4" />
          </Link>
        )}
      </section>

      <section className="bg-white rounded-card border border-slate-200 p-5">
        <h2 className="text-card-title text-slate-900 flex items-center gap-2">
          <Globe className="w-5 h-5 text-medivault-primary" /> {t('Language')}
        </h2>
        <p className="text-secondary text-slate-500 mt-1 mb-3">{t('Menus and labels. Your records keep their original wording.')}</p>
        <div role="radiogroup" aria-label={t('Language')} className="flex flex-wrap gap-2">
          {(
            [
              ['en', 'English'],
              ['bn', 'বাংলা'],
            ] as const
          ).map(([code, label]) => (
            <button
              key={code}
              role="radio"
              aria-checked={language === code}
              onClick={() => setLanguage(code)}
              className={`px-5 min-h-touch rounded-xl border text-label ${
                language === code
                  ? 'bg-medivault-primary text-white border-medivault-primary'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </section>

      {(user?.role === 'ASSISTANT' || user?.role === 'ADMIN') && user?.assistant_profile_id && <DeskSettings />}

      {isPatient && (
        <Link to="/patient/family" className="block bg-white rounded-card border border-slate-200 p-5 hover:bg-slate-50">
          <span className="text-card-title text-slate-900">{t('Family profiles')}</span>
          <span className="block text-secondary text-slate-500">{t('Keep records for children, parents or a spouse separate from yours.')}</span>
        </Link>
      )}

      {isPatient && (
        <section className="bg-white rounded-card border border-slate-200 p-5">
          <h2 className="text-card-title text-slate-900 flex items-center gap-2 mb-3">
            <ShieldCheck className="w-5 h-5 text-medivault-primary" /> {t('Active sharing')}
          </h2>
          {sharesError ? (
            <ErrorRetry message={sharesError} onRetry={loadShares} />
          ) : shares === null ? (
            <LoadingBlock />
          ) : shares.length === 0 ? (
            <p className="text-secondary text-slate-500">{t('No doctor currently has access to your records.')}</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {shares.map((sh) => (
                <li key={sh.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-body font-semibold text-slate-900">
                      {sh.doctor_name ? t('Dr. {0}', sh.doctor_name.replace(/^Dr\.?\s*/i, '')) : t('Not yet opened by a doctor')}
                      {sh.doctor_bmdc ? <span className="text-caption text-slate-500"> {t('· BM&DC {0}', sh.doctor_bmdc)}</span> : null}
                    </p>
                    <p className="text-caption text-slate-500 flex items-center gap-1">
                      <Clock className="w-3 h-3" /> {t('Expires {0}', new Date(sh.expires_at).toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' }))}
                    </p>
                  </div>
                  <button
                    onClick={() => setRevoking(sh)}
                    className="px-4 min-h-touch rounded-xl border border-rose-200 text-rose-700 text-label hover:bg-rose-50"
                  >
                    {t('Revoke access')}
                  </button>
                </li>
              ))}
            </ul>
          )}
          <Link to="/patient/sharing" className="mt-2 inline-flex items-center gap-1 text-label text-medivault-primaryDark hover:underline">
            <History className="w-4 h-4" /> {t('Sharing history and who viewed what')}
          </Link>
        </section>
      )}

      <nav aria-label={t('Privacy and help')} className="bg-white rounded-card border border-slate-200 divide-y divide-slate-100">
        {(
          [
            [`${base}/privacy`, Lock, t('Privacy & your data'), t('Who can see what, AI processing, getting or deleting your data')],
            [`${base}/help`, LifeBuoy, t('Help'), t('Short answers to common questions')],
          ] as const
        ).map(([to, Icon, label, hint]) => (
          <Link key={to} to={to} className="flex items-center gap-3 p-4 hover:bg-slate-50">
            <Icon className="w-5 h-5 text-medivault-primary shrink-0" />
            <span className="flex-1">
              <span className="block text-body font-semibold text-slate-900">{label}</span>
              <span className="block text-caption text-slate-500">{hint}</span>
            </span>
            <ChevronRight className="w-4 h-4 text-slate-400" />
          </Link>
        ))}
      </nav>

      {isPatient && (
        <section className="p-4 rounded-card border border-rose-200 bg-rose-50 text-rose-900 text-secondary flex items-start gap-2">
          <Siren className="w-5 h-5 shrink-0" />
          <span>{t('MediVault is not an emergency service. If symptoms are severe, seek urgent help — in Bangladesh call 999.')}</span>
        </section>
      )}

      <button
        onClick={() => setLogoutOpen(true)}
        className="w-full min-h-touch rounded-xl border border-slate-200 bg-white text-rose-700 text-label hover:bg-rose-50 flex items-center justify-center gap-2"
      >
        <LogOut className="w-4 h-4" /> {t('Log Out')}
      </button>

      <LogoutDialog isOpen={logoutOpen} onClose={() => setLogoutOpen(false)} />
      <ConfirmDialog
        isOpen={!!revoking}
        title={t('Revoke this doctor\'s access?')}
        confirmLabel={t('Revoke now')}
        tone="danger"
        busy={busy}
        onConfirm={revoke}
        onCancel={() => setRevoking(null)}
      >
        {t('The doctor will immediately lose access to the records shared with this pass.')}
      </ConfirmDialog>
    </main>
  );
};
