import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ShieldOff } from 'lucide-react';
import { Header } from '../../components/common/Header';
import { useAuth } from '../../context/AuthContext';
import { t, msg } from '../../i18n';

const HOME: Record<string, { to: string; label: string }> = {
  PATIENT: { to: '/patient', label: msg('Go to my health records') },
  DOCTOR: { to: '/doctor', label: msg('Go to my dashboard') },
  ASSISTANT: { to: '/assistant', label: msg('Go to the assistant desk') },
  ADMIN: { to: '/assistant', label: msg('Go to the assistant desk') },
};

const AREA: Record<string, string> = {
  '/patient': msg('the patient portal'),
  '/doctor': msg('the doctor chamber desk'),
  '/assistant': msg('the clinic assistant desk'),
};

/** Shown when a signed-in user opens a portal their role is not authorised for (design P04g). */
export const UnauthorizedPage: React.FC = () => {
  const { user } = useAuth();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from || '';
  const area = AREA[Object.keys(AREA).find((k) => from.startsWith(k)) || ''] || msg('this page');
  const home = HOME[user?.role || ''] || { to: '/login', label: t('Sign in') };

  return (
    <div className="min-h-screen bg-medivault-bg flex flex-col">
      <Header />
      <main className="flex-1 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white rounded-2xl border border-slate-200 p-8 text-center shadow-sm">
          <ShieldOff className="w-10 h-10 mx-auto text-slate-400 mb-3" />
          <h1 className="text-lg font-bold text-medivault-navy">{t('Access not available')}</h1>
          <p className="text-sm text-slate-600 mt-2">
            {t('Your account is not authorised for {0}. Each MediVault account has one role, and access is never widened from the browser.', t(area))}
          </p>
          <p className="text-xs text-slate-500 mt-2">
            {t('If you also work in another role, sign in with that account instead.')}
          </p>
          <Link
            to={home.to}
            className="inline-block mt-5 px-5 py-2.5 rounded-xl bg-medivault-primary text-white text-sm font-bold hover:bg-teal-700"
          >
            {t(home.label)}
          </Link>
        </div>
      </main>
    </div>
  );
};
