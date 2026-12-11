import React, { useState, useEffect } from 'react';
import { useParams } from 'react-router-dom';
import { queueApi, ClinicDisplayResponse } from '../../api/queue';
import { useQueueWebSocket } from '../../hooks/useQueueWebSocket';
import { Shield, Clock, Tv } from 'lucide-react';
import { queueStateLabel } from '../../utils/queueLabels';
import { t, dateLocale, getLanguage } from '../../i18n';

const FALLBACK_REFRESH_MS = 30_000;

export const WaitingRoomTvPage: React.FC = () => {
  const { clinicId } = useParams();
  const [displayData, setDisplayData] = useState<ClinicDisplayResponse | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [currentTime, setCurrentTime] = useState<string>(new Date().toLocaleTimeString(dateLocale()));

  const loadDisplay = async () => {
    if (!clinicId) return;
    try {
      const data = await queueApi.getClinicDisplay(clinicId);
      setDisplayData(data);
      setLoadFailed(false);
    } catch {
      setLoadFailed(true);
    }
  };

  useEffect(() => {
    loadDisplay();
    const clock = setInterval(() => setCurrentTime(new Date().toLocaleTimeString(dateLocale())), 1000);
    // Safety net: refresh periodically even if the live connection is down.
    const refresh = setInterval(loadDisplay, FALLBACK_REFRESH_MS);
    return () => {
      clearInterval(clock);
      clearInterval(refresh);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clinicId]);

  // Real-time WebSocket hook to update TV display instantly
  const { isConnected } = useQueueWebSocket(clinicId, undefined, () => {
    loadDisplay();
  });

  return (
    <div className="min-h-screen bg-slate-950 text-white flex flex-col p-6 sm:p-10 select-none">
      {/* Top TV Header Bar */}
      <header className="flex items-center justify-between pb-6 border-b border-slate-800">
        <div className="flex items-center space-x-4">
          <div className="w-14 h-14 rounded-2xl bg-gradient-to-tr from-medivault-primary to-medivault-accent flex items-center justify-center text-white shadow-xl">
            <Shield className="w-8 h-8" />
          </div>
          <div>
            <h1 className="text-3xl font-black tracking-tight text-white">
              {displayData?.clinic_name || t('MediVault Clinic')}
            </h1>
            <p className="text-sm font-semibold text-teal-400 mt-0.5">
              {t('{0}Live Chamber Serial Monitor', displayData?.branch ? `${displayData.branch} • ` : '')}
            </p>
          </div>
        </div>

        <div className="flex items-center space-x-6 text-right">
          <div>
            <span className="text-3xl font-black font-mono text-white tracking-widest block">
              {currentTime}
            </span>
            <span className="text-xs text-slate-400 font-medium">
              {t('{0} (Dhaka)', displayData?.date || new Date().toLocaleDateString(dateLocale(), { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }))}
            </span>
          </div>
          <div
            className={`w-3 h-3 rounded-full ${isConnected ? 'bg-emerald-500 animate-ping' : 'bg-amber-500'}`}
            title={isConnected ? t('Live updates connected') : t('Reconnecting — refreshing every 30 seconds')}
          />
        </div>
      </header>

      {/* Main Display Grid: Large Chamber Cards or Empty Waiting Room */}
      <main className="flex-1 my-8 flex items-center justify-center">
        {loadFailed && !displayData ? (
          <div className="bg-slate-900/60 rounded-3xl border border-slate-800 p-12 text-center max-w-lg mx-auto">
            <Tv className="w-16 h-16 text-slate-600 mx-auto mb-4" />
            <h2 className="text-2xl font-bold text-slate-300">{t('Display unavailable')}</h2>
            <p className="text-sm text-slate-500 mt-2">
              {t('This clinic display could not be loaded. Check the display link with the clinic assistant desk.')}
            </p>
          </div>
        ) : !displayData?.chambers || displayData.chambers.length === 0 ? (
          <div className="bg-slate-900/60 rounded-3xl border border-slate-800 p-12 text-center max-w-lg mx-auto">
            <Tv className="w-16 h-16 text-slate-600 mx-auto mb-4 animate-pulse" />
            <h2 className="text-2xl font-bold text-slate-300">{t('No Active Chamber Consultations')}</h2>
            <p className="text-sm text-slate-500 mt-2">
              {t('There are currently no active consultation queues or doctor sessions registered for this clinic today.')}
            </p>
            <p className="text-xs text-teal-400 mt-4">
              {t('Waiting room display will update automatically in real-time when a doctor begins consultations.')}
            </p>
          </div>
        ) : (
          <div className="w-full grid grid-cols-1 md:grid-cols-2 gap-8 items-stretch">
            {displayData.chambers.map((chamber) => (
              <div
                key={chamber.doctor_id}
                className="bg-slate-900/90 rounded-3xl border-2 border-slate-800 p-8 flex flex-col justify-between shadow-2xl relative overflow-hidden"
              >
                {/* Chamber Indicator Bar */}
                <div className="flex items-start justify-between">
                  <div>
                    <span className="text-xs font-bold uppercase tracking-widest text-teal-400 bg-teal-950/80 px-3 py-1 rounded-full border border-teal-800">
                      {chamber.chamber_number}
                    </span>
                    <h2 className="text-2xl font-black text-white mt-3 leading-tight">
                      {chamber.doctor_name}
                    </h2>
                    <p className="text-sm text-slate-400 font-medium">{chamber.specialties}</p>
                  </div>
                </div>

                {/* Huge Serving Token */}
                <div className="my-8 py-8 bg-slate-950/80 rounded-2xl border border-slate-800/80 flex flex-col items-center justify-center text-center">
                  <span className="text-xs font-extrabold uppercase tracking-widest text-slate-400 mb-2">
                    {t('NOW CONSULTING / বর্তমান সিরিয়াল')}
                  </span>
                  <div className="text-7xl sm:text-8xl font-black font-mono text-emerald-400 tracking-wider animate-pulse">
                    {chamber.current_token}
                  </div>
                  <span className="text-xs font-bold mt-2 text-teal-300 uppercase tracking-widest">
                    {getLanguage() === 'bn'
                      ? queueStateLabel(chamber.current_state, 'bn')
                      : `${queueStateLabel(chamber.current_state)} / ${queueStateLabel(chamber.current_state, 'bn')}`}
                  </span>
                </div>

                {/* Upcoming Tokens Row */}
                <div className="pt-4 border-t border-slate-800/80">
                  <div className="flex items-center justify-between text-xs text-slate-400 font-bold uppercase tracking-wider mb-3">
                    <span className="flex items-center space-x-1.5">
                      <Clock className="w-4 h-4 text-slate-500" />
                      <span>{t('NEXT IN LINE / পরবর্তী সিরিয়াল:')}</span>
                    </span>
                    <span className="text-slate-500 font-normal">{t('{0} waiting', chamber.waiting_count)}</span>
                  </div>
                  <div className="flex items-center space-x-3">
                    {chamber.upcoming_tokens.map((tok, idx) => (
                      <div
                        key={idx}
                        className="flex-1 py-3 bg-slate-800/60 border border-slate-700/60 rounded-xl text-center font-mono font-bold text-lg text-slate-200"
                      >
                        {tok}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </main>

      {/* Footer Ticker */}
      <footer className="text-center py-3 bg-slate-900 rounded-2xl border border-slate-800 text-xs text-slate-400 font-medium">
        {t('অনুগ্রহ করে আপনার সিরিয়াল ডাকা হলে চেম্বারে প্রবেশ করুন। তথ্যের জন্য অ্যাসিস্ট্যান্ট ডেস্কে যোগাযোগ করুন। (Please proceed to the chamber when your serial is called.)')}
      </footer>
    </div>
  );
};

