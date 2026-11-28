import React, { useEffect, useRef } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import {
  Home,
  FileText,
  Pill,
  Bot,
  MoreHorizontal,
  Stethoscope,
  ClipboardList,
  Users,
  Tv,
} from 'lucide-react';
import { Header } from './Header';
import { OfflineBanner } from './OfflineBanner';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';

interface NavItem {
  to: string;
  labelKey: string;
  Icon: React.FC<{ className?: string }>;
  end?: boolean;
  external?: boolean;
}

/**
 * Per-role sections, following the role navigation in Designs/01 (Home / Records / Medications /
 * Ask AI / More for patients). Only sections that exist are listed — no dead links.
 * Web layout: a navigation bar under the header that scrolls horizontally on narrow screens;
 * the mobile app will use the designed bottom tab bar instead.
 */
const navFor = (role: string | null, clinicId?: string): NavItem[] => {
  switch (role) {
    case 'PATIENT':
      return [
        { to: '/patient', labelKey: 'nav_home', Icon: Home, end: true },
        { to: '/patient/records', labelKey: 'nav_records', Icon: FileText },
        { to: '/patient/medications', labelKey: 'nav_medications', Icon: Pill },
        { to: '/patient/ask', labelKey: 'nav_ask_ai', Icon: Bot },
        { to: '/patient/more', labelKey: 'nav_more', Icon: MoreHorizontal },
      ];
    case 'DOCTOR':
      return [
        { to: '/doctor', labelKey: 'nav_queue', Icon: Stethoscope, end: true },
        { to: '/doctor/prescriptions', labelKey: 'nav_prescriptions', Icon: ClipboardList },
        { to: '/doctor/more', labelKey: 'nav_more', Icon: MoreHorizontal },
      ];
    case 'ASSISTANT':
    case 'ADMIN':
      return [
        { to: '/assistant', labelKey: 'nav_desk', Icon: Users, end: true },
        ...(clinicId ? [{ to: `/display/${clinicId}`, labelKey: 'nav_tv', Icon: Tv, external: true }] : []),
        { to: '/assistant/more', labelKey: 'nav_more', Icon: MoreHorizontal },
      ];
    default:
      return [];
  }
};

export const AppShell: React.FC = () => {
  const { role, user } = useAuth();
  const { t } = useLanguage();
  const items = navFor(role, user?.clinic_id);
  const location = useLocation();
  const navRef = useRef<HTMLDivElement>(null);

  // On narrow screens the nav scrolls sideways: keep the current section visible.
  useEffect(() => {
    const active = navRef.current?.querySelector<HTMLElement>("a[aria-current='page']");
    active?.scrollIntoView({ block: 'nearest', inline: 'center' });
  }, [location.pathname]);

  const linkCls = ({ isActive }: { isActive: boolean }) =>
    `flex items-center gap-2 px-3.5 min-h-touch rounded-xl text-secondary font-semibold whitespace-nowrap transition ${
      isActive ? 'bg-teal-50 text-medivault-primaryDark' : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
    }`;

  return (
    <div className="min-h-screen bg-medivault-background flex flex-col">
      <Header />
      <OfflineBanner />
      {items.length > 0 && (
        <nav aria-label={t('main_navigation')} className="bg-white border-b border-slate-200 sticky top-16 z-30">
          <div ref={navRef} className="max-w-7xl mx-auto px-2 sm:px-6 lg:px-8 flex gap-1 overflow-x-auto py-1.5">
            {items.map(({ to, labelKey, Icon, end, external }) =>
              external ? (
                <a key={to} href={to} target="_blank" rel="noreferrer" className={linkCls({ isActive: false })}>
                  <Icon className="w-5 h-5" />
                  <span>{t(labelKey)}</span>
                </a>
              ) : (
                <NavLink key={to} to={to} end={end} className={linkCls}>
                  <Icon className="w-5 h-5" />
                  <span>{t(labelKey)}</span>
                </NavLink>
              ),
            )}
          </div>
        </nav>
      )}
      <Outlet />
    </div>
  );
};
