import React, { Suspense, useEffect, useRef } from 'react';
import { NavLink, Outlet, useLocation, Link } from 'react-router-dom';
import { ActiveProfileProvider, useActiveProfile } from '../../context/ActiveProfileContext';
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
  CalendarDays,
  FileBarChart,
  LayoutDashboard,
  UsersRound,
  FlaskConical,
} from 'lucide-react';
import { Header } from './Header';
import { OfflineBanner } from './OfflineBanner';
import { ConsentGate } from './ConsentGate';
import { LoadingBlock } from './States';
import { useAuth } from '../../context/AuthContext';
import { t, msg } from '../../i18n';
import { relationshipLabel } from '../../utils/labels';

interface NavItem {
  to: string;
  label: string;
  Icon: React.FC<{ className?: string }>;
  end?: boolean;
  external?: boolean;
}

/**
 * Per-role sections, following the role navigation in Designs/01 (Home / Records / Medications /
 * Ask AI / More for patients). The web nav also lists Appointments and Reports, which the mobile
 * design reaches from Home/More. Only sections that exist are listed — no dead links.
 * Web layout: a navigation bar under the header that scrolls horizontally on narrow screens;
 * the mobile app will use the designed bottom tab bar instead.
 */
const navFor = (role: string | null, clinicId?: string): NavItem[] => {
  switch (role) {
    case 'PATIENT':
      return [
        { to: '/patient', label: msg('Home'), Icon: Home, end: true },
        { to: '/patient/records', label: msg('Records'), Icon: FileText },
        { to: '/patient/medications', label: msg('Medications'), Icon: Pill },
        { to: '/patient/appointments', label: msg('Appointments'), Icon: CalendarDays },
        { to: '/patient/reports', label: msg('Reports'), Icon: FileBarChart },
        { to: '/patient/ask', label: msg('Ask AI'), Icon: Bot },
        { to: '/patient/more', label: msg('More'), Icon: MoreHorizontal },
      ];
    case 'DOCTOR':
      return [
        { to: '/doctor', label: msg('Dashboard'), Icon: LayoutDashboard, end: true },
        { to: '/doctor/chamber', label: msg('Chamber'), Icon: Stethoscope },
        { to: '/doctor/patients', label: msg('Patients'), Icon: UsersRound },
        { to: '/doctor/lab-results', label: msg('Lab results'), Icon: FlaskConical },
        { to: '/doctor/prescriptions', label: msg('Prescriptions'), Icon: ClipboardList },
        { to: '/doctor/more', label: msg('More'), Icon: MoreHorizontal },
      ];
    case 'ASSISTANT':
    case 'ADMIN':
      return [
        { to: '/assistant', label: msg('Queue desk'), Icon: Users, end: true },
        { to: '/assistant/appointments', label: msg('Appointments'), Icon: CalendarDays },
        { to: '/assistant/patients', label: msg('Patients'), Icon: UsersRound },
        ...(clinicId ? [{ to: `/display/${clinicId}`, label: msg('TV display'), Icon: Tv, external: true }] : []),
        { to: '/assistant/more', label: msg('More'), Icon: MoreHorizontal },
      ];
    default:
      return [];
  }
};

/** Pages that show the selected family profile; the rest are account-level. */
const PROFILE_AWARE = ['/patient', '/patient/records', '/patient/timeline', '/patient/medications', '/patient/alerts', '/patient/ask', '/patient/trends'];

const PatientProfileBar: React.FC = () => {
  const { user } = useAuth();
  const { members, activeId, activeMember, setActive } = useActiveProfile();
  const location = useLocation();
  const path = location.pathname.replace(/\/$/, '') || '/';
  const aware = PROFILE_AWARE.some((p) => path === p || (p !== "/patient" && path.startsWith(`${p}/`)));
  if (members.length === 0 && !activeId) {
    return null; // no family profiles yet: nothing to switch
  }
  return (
    <div className={`border-b ${activeMember ? 'bg-amber-50 border-amber-200' : 'bg-slate-50 border-slate-200'}`}>
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-secondary">
        <label className="flex items-center gap-2">
          <UsersRound className="w-4 h-4 text-slate-500" />
          <span className="text-slate-600">{t('Viewing')}</span>
          <select
            value={activeId || ''}
            onChange={(e) => setActive(e.target.value || null)}
            className="px-2 py-1 border border-slate-300 rounded-lg bg-white text-slate-900 font-semibold"
            aria-label={t('Whose health records to show')}
          >
            <option value="">{t('{0} (me)', user?.full_name)}</option>
            {members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.full_name} ({relationshipLabel(m.relationship)})
              </option>
            ))}
          </select>
        </label>
        {activeMember && aware && (
          <span className="text-amber-900">{t('Readings, medicines and records you add here are saved to {0}\'s profile.', activeMember.full_name)}</span>
        )}
        {activeMember && !aware && path !== '/patient/family' && (
          <span className="text-slate-600">{t('This page is for your own account and is not filtered by family profile.')}</span>
        )}
        <Link to="/patient/family" className="ml-auto text-label text-medivault-primaryDark hover:underline">
          {t('Manage family')}
        </Link>
      </div>
    </div>
  );
};

export const AppShell: React.FC = () => (
  <ActiveProfileProvider>
    <ShellInner />
  </ActiveProfileProvider>
);

const ShellInner: React.FC = () => {
  const { role, user } = useAuth();
  const { activeId } = useActiveProfile();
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
        <nav aria-label={t('Main navigation')} className="bg-white border-b border-slate-200 sticky top-16 z-30">
          <div ref={navRef} className="max-w-7xl mx-auto px-2 sm:px-6 lg:px-8 flex gap-1 overflow-x-auto py-1.5">
            {items.map(({ to, label, Icon, end, external }) =>
              external ? (
                <a key={to} href={to} target="_blank" rel="noreferrer" className={linkCls({ isActive: false })}>
                  <Icon className="w-5 h-5" />
                  <span>{t(label)}</span>
                </a>
              ) : (
                <NavLink key={to} to={to} end={end} className={linkCls}>
                  <Icon className="w-5 h-5" />
                  <span>{t(label)}</span>
                </NavLink>
              ),
            )}
          </div>
        </nav>
      )}
      {role === 'PATIENT' && <PatientProfileBar />}
      {/* Remount the page when the viewed person changes so every fetch is for that person. */}
      <div key={role === 'PATIENT' ? activeId || 'self' : 'staff'} className="flex-1 flex flex-col">
        <ConsentGate>
          {/* Pages load on first use: keep the header and navigation while one arrives. */}
          <Suspense fallback={<LoadingBlock />}>
            <Outlet />
          </Suspense>
        </ConsentGate>
      </div>
    </div>
  );
};
