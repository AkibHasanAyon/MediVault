import React, { useState, useEffect, useCallback } from 'react';
import { LiveQueueBoard } from '../../components/assistant/LiveQueueBoard';
import { WalkInRegistrationModal } from '../../components/assistant/WalkInRegistrationModal';
import { queueApi, QueueEntry, DailyQueueSummary } from '../../api/queue';
import { useQueueWebSocket } from '../../hooks/useQueueWebSocket';
import { Users, UserPlus, Tv } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { PendingApprovalCard } from '../../components/common/PendingApprovalCard';
import { t, pl } from '../../i18n';

export const AssistantDeskPage: React.FC = () => {
  const { user } = useAuth();
  const [entries, setEntries] = useState<QueueEntry[]>([]);
  const [summary, setSummary] = useState<DailyQueueSummary | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);

  // Clinic and its doctors come from the signed-in assistant's profile (no hard-coded ids).
  const clinicId = user?.clinic_id;
  const clinicDoctors = user?.clinic_doctors || [];

  const loadData = useCallback(async () => {
    try {
      const [queueRes, sumRes] = await Promise.all([
        queueApi.getTodayQueue(clinicId),
        queueApi.getDailySummary(clinicId),
      ]);
      setEntries(queueRes || []);
      setSummary(sumRes);
    } catch {
      setEntries([]);
      setSummary(null);
    }
  }, [clinicId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Sync queue in real time via WebSocket
  useQueueWebSocket(clinicId, undefined, () => {
    loadData();
  });

  // Until an administrator approves the desk (T10.52), the queue tools stay closed.
  if (user?.desk_active === false || !clinicId) {
    return (
      <main className="flex-1 max-w-3xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-4">
        <h1 className="text-page-title text-slate-900">{t('Clinic desk')}</h1>
        <PendingApprovalCard title={clinicId ? t('Your desk is waiting for approval') : t('No clinic is linked to this account')}>
          {clinicId ? (
            <p>
              {t('You registered for {0}{1}. A MediVault administrator activates your desk once the clinic confirms you. Issuing tokens and the live queue open after that.', user?.clinic_name, user?.clinic_branch ? `, ${user.clinic_branch}` : '')}
            </p>
          ) : (
            <p>{t('Ask MediVault support to link your account to your clinic. The desk opens once it is linked and approved.')}</p>
          )}
        </PendingApprovalCard>
      </main>
    );
  }

  return (
    <div className="flex-1 flex flex-col">

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
        {/* Top Header & Actions */}
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 bg-white p-6 rounded-2xl border border-slate-200 shadow-sm">
          <div>
            <h1 className="text-xl font-bold text-medivault-navy flex items-center space-x-2">
              <Users className="w-6 h-6 text-medivault-primary" />
              <span>{t('Clinic Assistant Queue Desk')}</span>
            </h1>
            <p className="text-xs text-slate-500 mt-1">
              {t('{0}{1} • Walk-in registration & chamber queue', user?.clinic_name
                ? `${user.clinic_name}${user.clinic_branch ? `, ${user.clinic_branch}` : ''}`
                : t('No clinic assigned to this account'), user?.desk_serial ? ` • ${user.desk_serial}` : '')}
            </p>
          </div>

          <div className="flex items-center space-x-3">
            {clinicId && (
            <Link
              to={`/display/${clinicId}`}
              target="_blank"
              className="flex items-center space-x-1.5 px-4 py-2 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 hover:bg-slate-50 transition"
            >
              <Tv className="w-4 h-4 text-slate-500" />
              <span>{t('Waiting Room TV Display')}</span>
            </Link>
            )}

            <button
              onClick={() => setIsModalOpen(true)}
              className="flex items-center space-x-1.5 px-5 py-2.5 bg-medivault-primary text-white rounded-xl text-xs font-bold hover:bg-teal-700 transition shadow-sm"
            >
              <UserPlus className="w-4 h-4" />
              <span>{t('Issue Serial Token')}</span>
            </button>
          </div>
        </div>

        {/* Analytics Summary Cards */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <div className="p-4 bg-white rounded-2xl border border-slate-200 shadow-sm">
            <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">
              {t('Total Registered')}
            </span>
            <span className="text-2xl font-black text-slate-900 mt-1 block">
              {summary?.metrics?.total_registered ?? entries.length}
            </span>
            <span className="text-[11px] text-teal-600 font-medium">{t('Daily Chamber Intake')}</span>
          </div>

          <div className="p-4 bg-white rounded-2xl border border-slate-200 shadow-sm">
            <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">
              {t('Completed (Seen)')}
            </span>
            <span className="text-2xl font-black text-emerald-600 mt-1 block">
              {summary?.metrics?.total_completed ?? 0}
            </span>
            <span className="text-[11px] text-slate-400">{t('Prescriptions Signed')}</span>
          </div>

          <div className="p-4 bg-white rounded-2xl border border-slate-200 shadow-sm">
            <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">
              {t('Avg. Patient Wait')}
            </span>
            <span className="text-2xl font-black text-slate-900 mt-1 block">
              {summary?.metrics?.avg_wait_minutes != null ? (
                <>
                  {summary.metrics.avg_wait_minutes} <span className="text-xs font-normal text-slate-400">{t('mins')}</span>
                </>
              ) : (
                <span className="text-base font-bold text-slate-400">{t('Unavailable')}</span>
              )}
            </span>
            <span className="text-[11px] text-slate-400">{t('Lobby Arrival to Call')}</span>
          </div>

          <div className="p-4 bg-white rounded-2xl border border-slate-200 shadow-sm">
            <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">
              {t('No-Show Rate')}
            </span>
            <span className="text-2xl font-black text-rose-600 mt-1 block">
              {summary?.metrics?.no_show_rate_percent != null ? `${summary.metrics.no_show_rate_percent}%` : '--'}
            </span>
            <span className="text-[11px] text-slate-400">{t('Absence Rate Today')}</span>
          </div>
        </div>

        {/* End-of-day detail (design A08): every number shows what it is based on */}
        {summary?.metrics && (
          <div className="bg-white rounded-2xl border border-slate-200 px-5 py-3 text-xs text-slate-600 flex flex-wrap gap-x-6 gap-y-1">
            <span>
              <strong className="text-slate-900">{t('Consultation time:')}</strong>{' '}
              {summary.metrics.avg_consultation_minutes != null
                ? t('about {0} min (from {1} visit{2} today)', summary.metrics.avg_consultation_minutes, summary.metrics.consultation_samples ?? '?', pl(summary.metrics.consultation_samples))
                : t('unavailable — no finished visits with call and finish times yet')}
            </span>
            <span>
              <strong className="text-slate-900">{t('Now:')}</strong> {t('{0} waiting · {1} called or in chamber', summary.metrics.total_waiting, summary.metrics.total_in_chamber)}
            </span>
            <span>
              <strong className="text-slate-900">{t('Not seen:')}</strong> {t('{0} skipped · {1} no-show', summary.metrics.total_skipped, summary.metrics.total_no_show)}
            </span>
            {!!summary.metrics.completed_with_incomplete_timestamps && (
              <span className="text-amber-800">
                {t('{0} finished visit(s) lack call/finish times and are left out of averages', summary.metrics.completed_with_incomplete_timestamps)}
              </span>
            )}
          </div>
        )}

        {/* Live Queue Table */}
        <LiveQueueBoard entries={entries} onRefresh={loadData} />
      </main>

      <WalkInRegistrationModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        doctors={clinicDoctors}
        clinicId={clinicId}
        onSuccess={() => loadData()}
      />
    </div>
  );
};

