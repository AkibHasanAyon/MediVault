import React, { useState } from 'react';
import { LogoutDialog } from './LogoutDialog';
import { NotificationBell } from './NotificationBell';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import { Shield, Globe, LogOut, User as UserIcon } from 'lucide-react';
import { Link } from 'react-router-dom';
import { t, msg } from '../../i18n';

const ROLE_LABEL: Record<string, string> = {
  PATIENT: msg('Patient'),
  DOCTOR: msg('Doctor'),
  ASSISTANT: msg('Clinic assistant'),
  ADMIN: msg('Administrator'),
};

export const Header: React.FC = () => {
  const { user, isAuthenticated } = useAuth();
  const { language, toggleLanguage } = useLanguage();

  const [confirmLogout, setConfirmLogout] = useState(false);

  return (
    <header className="bg-white border-b border-slate-200 sticky top-0 z-40">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-3">
        {/* Brand */}
        <Link to="/" className="flex items-center space-x-3 min-w-0">
          <div className="w-10 h-10 shrink-0 rounded-xl bg-gradient-to-tr from-medivault-primary to-medivault-accent flex items-center justify-center text-white shadow-md">
            <Shield className="w-6 h-6" />
          </div>
          {/* The wordmark gives way to the controls on very narrow phones; the logo stays. */}
          <span className="hidden min-[440px]:inline text-xl font-bold tracking-tight text-medivault-navy">{t('MediVault')}</span>
        </Link>

        <div className="flex items-center space-x-2 sm:space-x-3">
          {/* Bilingual Language Switcher */}
          <button
            onClick={toggleLanguage}
            className="flex items-center space-x-1 px-3 py-1.5 rounded-lg border border-slate-200 text-sm font-medium text-slate-700 hover:bg-slate-50 transition"
            title={t('Toggle Bangla / English')}
          >
            <Globe className="w-4 h-4 text-medivault-primary" />
            <span>{language === 'en' ? 'বাংলা' : 'EN'}</span>
          </button>

          {isAuthenticated && <NotificationBell />}

          {isAuthenticated ? (
            <div className="flex items-center space-x-2 pl-2 border-l border-slate-200">
              <div className="w-8 h-8 rounded-full bg-slate-200 flex items-center justify-center text-slate-700 font-semibold text-xs">
                {user?.full_name?.charAt(0) || <UserIcon className="w-4 h-4" />}
              </div>
              <div className="hidden lg:block text-left">
                <p className="text-xs font-semibold text-slate-900 leading-tight">{user?.full_name}</p>
                <p className="text-[11px] text-slate-500">{t(ROLE_LABEL[user?.role || ''] || user?.role || '')}</p>
              </div>
              <button
                onClick={() => setConfirmLogout(true)}
                className="p-2 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-50 transition"
                title={t('Log Out')}
                aria-label={t('Log Out')}
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <Link
              to="/login"
              className="px-4 py-2 rounded-lg bg-medivault-primary text-white text-sm font-medium hover:bg-teal-700 transition shadow-sm"
            >
              {t('Sign In')}
            </Link>
          )}
        </div>
      </div>
      <LogoutDialog isOpen={confirmLogout} onClose={() => setConfirmLogout(false)} />
    </header>
  );
};
