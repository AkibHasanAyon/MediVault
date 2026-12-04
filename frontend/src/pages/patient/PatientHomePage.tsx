import React, { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { QrCode, FileText, Bot, Pill, ChevronRight, CalendarDays, FileBarChart, ShieldAlert } from 'lucide-react';
import { VitalsDashboard } from '../../components/patient/VitalsDashboard';
import { MedicationTodayCard } from '../../components/patient/MedicationTodayCard';
import { EphemeralQrModal } from '../../components/patient/EphemeralQrModal';
import { ErrorRetry } from '../../components/common/States';
import { vitalsApi, VitalsSummary } from '../../api/vitals';
import { medicationsApi, TodayMedicationsResponse } from '../../api/medications';
import { useAuth } from '../../context/AuthContext';
import { useActiveProfile } from '../../context/ActiveProfileContext';
import { useLanguage } from '../../context/LanguageContext';

/** Patient Home (Designs P05): today's readings and doses, the consultation pass, shortcuts. */
export const PatientHomePage: React.FC = () => {
  const { user } = useAuth();
  const { activeMember } = useActiveProfile();
  const { t } = useLanguage();
  const [summary, setSummary] = useState<VitalsSummary | null>(null);
  const [schedule, setSchedule] = useState<TodayMedicationsResponse | null>(null);
  const [failed, setFailed] = useState<string[]>([]);
  const [isRetrying, setIsRetrying] = useState(false);
  const [isQrOpen, setIsQrOpen] = useState(false);

  const load = useCallback(async () => {
    const [sumRes, schedRes] = await Promise.allSettled([vitalsApi.getSummary(), medicationsApi.getTodaySchedule()]);
    const nowFailed: string[] = [];
    if (sumRes.status === 'fulfilled') setSummary(sumRes.value);
    else nowFailed.push('health readings');
    if (schedRes.status === 'fulfilled') setSchedule(schedRes.value);
    else nowFailed.push("today's medicines");
    setFailed(nowFailed);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const retry = async () => {
    setIsRetrying(true);
    await load();
    setIsRetrying(false);
  };

  const shortcuts = [
    { to: '/patient/records', label: t('nav_records'), hint: 'Upload and review documents', Icon: FileText },
    { to: '/patient/medications', label: t('nav_medications'), hint: 'Doses, reviews and history', Icon: Pill },
    { to: '/patient/appointments', label: t('nav_appointments'), hint: 'Book a visit and answer pre-visit questions', Icon: CalendarDays },
    { to: '/patient/reports', label: t('nav_reports'), hint: 'Monthly summary of your readings', Icon: FileBarChart },
    { to: '/patient/alerts', label: 'Danger alerts', hint: 'Alert history and thresholds', Icon: ShieldAlert },
    { to: '/patient/ask', label: t('nav_ask_ai'), hint: 'Questions about your records', Icon: Bot },
  ];

  return (
    <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
      <div className="bg-gradient-to-r from-medivault-navy to-medivault-primary rounded-card p-6 sm:p-8 text-white flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-page-title">
            {activeMember ? `${activeMember.full_name}'s health` : `Welcome back, ${user?.full_name || 'Patient'}`}
          </h1>
          <p className="text-secondary text-white/80 mt-1 max-w-lg">
            Your readings, medicines and records in one place. Share them with a doctor only when you choose.
          </p>
        </div>
        <button
          onClick={() => setIsQrOpen(true)}
          className="flex items-center gap-2 px-5 min-h-touch bg-white text-medivault-navy rounded-xl text-label hover:bg-teal-50 transition shadow"
        >
          <QrCode className="w-5 h-5 text-medivault-primary" />
          <span>Consultation QR Pass</span>
        </button>
      </div>

      {failed.length > 0 && (
        <ErrorRetry
          message={`Some information could not be loaded: ${failed.join(', ')}. What you see may be out of date.`}
          onRetry={retry}
          retrying={isRetrying}
        />
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2">
          <VitalsDashboard summary={summary} onRefresh={load} />
        </div>
        <div className="space-y-6">
          <MedicationTodayCard scheduleData={schedule} onRefresh={load} />
          <div className="bg-white rounded-card border border-slate-200 divide-y divide-slate-100">
            {shortcuts.map(({ to, label, hint, Icon }) => (
              <Link key={to} to={to} className="flex items-center justify-between gap-3 px-4 min-h-[56px] hover:bg-slate-50">
                <span className="flex items-center gap-3">
                  <Icon className="w-5 h-5 text-medivault-primary" />
                  <span>
                    <span className="block text-body font-semibold text-slate-900">{label}</span>
                    <span className="block text-caption text-slate-500">{hint}</span>
                  </span>
                </span>
                <ChevronRight className="w-4 h-4 text-slate-400" />
              </Link>
            ))}
          </div>
        </div>
      </div>

      <EphemeralQrModal isOpen={isQrOpen} onClose={() => setIsQrOpen(false)} />
    </main>
  );
};
