import React from 'react';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import { Shield, Globe, LogOut, User as UserIcon, Activity, Stethoscope, Users } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';

/** Each signed-in user sees only their own portal; there is no role switching in the UI. */
const PORTAL = {
  PATIENT: { to: '/patient', labelKey: 'patient_portal', Icon: Activity },
  DOCTOR: { to: '/doctor', labelKey: 'doctor_chamber', Icon: Stethoscope },
  ASSISTANT: { to: '/assistant', labelKey: 'assistant_desk', Icon: Users },
  ADMIN: { to: '/assistant', labelKey: 'assistant_desk', Icon: Users },
} as const;

const ROLE_LABEL: Record<string, string> = {
  PATIENT: 'Patient',
  DOCTOR: 'Doctor',
  ASSISTANT: 'Clinic assistant',
  ADMIN: 'Administrator',
};

export const Header: React.FC = () => {
  const { user, role, logout, isAuthenticated } = useAuth();
  const { language, toggleLanguage, t } = useLanguage();
  const navigate = useNavigate();
  const portal = role ? PORTAL[role] : null;

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  return (
    <header className="bg-white border-b border-slate-200 sticky top-0 z-40">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-3">
        {/* Brand */}
        <Link to="/" className="flex items-center space-x-3 min-w-0">
          <div className="w-10 h-10 shrink-0 rounded-xl bg-gradient-to-tr from-medivault-primary to-medivault-accent flex items-center justify-center text-white shadow-md">
            <Shield className="w-6 h-6" />
          </div>
          <span className="text-xl font-bold tracking-tight text-medivault-navy">MediVault</span>
        </Link>

        {/* The signed-in role's portal only */}
        {isAuthenticated && portal && (
          <nav className="hidden sm:flex items-center">
            <Link
              to={portal.to}
              className="flex items-center space-x-1.5 px-3 py-1.5 rounded-lg text-sm font-medium bg-teal-50 text-medivault-primary"
            >
              <portal.Icon className="w-4 h-4" />
              <span>{t(portal.labelKey)}</span>
            </Link>
          </nav>
        )}

        <div className="flex items-center space-x-2 sm:space-x-3">
          {/* Bilingual Language Switcher */}
          <button
            onClick={toggleLanguage}
            className="flex items-center space-x-1 px-3 py-1.5 rounded-lg border border-slate-200 text-sm font-medium text-slate-700 hover:bg-slate-50 transition"
            title="Toggle Bangla / English"
          >
            <Globe className="w-4 h-4 text-medivault-primary" />
            <span>{language === 'en' ? 'বাংলা' : 'EN'}</span>
          </button>

          {isAuthenticated ? (
            <div className="flex items-center space-x-2 pl-2 border-l border-slate-200">
              <div className="w-8 h-8 rounded-full bg-slate-200 flex items-center justify-center text-slate-700 font-semibold text-xs">
                {user?.full_name?.charAt(0) || <UserIcon className="w-4 h-4" />}
              </div>
              <div className="hidden lg:block text-left">
                <p className="text-xs font-semibold text-slate-900 leading-tight">{user?.full_name}</p>
                <p className="text-[11px] text-slate-500">{ROLE_LABEL[user?.role || ''] || user?.role}</p>
              </div>
              <button
                onClick={handleLogout}
                className="p-2 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-50 transition"
                title={t('logout')}
                aria-label={t('logout')}
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <Link
              to="/login"
              className="px-4 py-2 rounded-lg bg-medivault-primary text-white text-sm font-medium hover:bg-teal-700 transition shadow-sm"
            >
              {t('login')}
            </Link>
          )}
        </div>
      </div>
    </header>
  );
};
