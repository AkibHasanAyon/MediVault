import React, { useState } from 'react';
import { Pill, Check, Clock, AlertTriangle, ShieldCheck, AlertCircle } from 'lucide-react';
import { TodayMedicationsResponse, TodayDose, MedicationReminder, medicationsApi } from '../../api/medications';
import { getApiErrorMessage } from '../../utils/apiError';
import { doseSlotLabel } from '../../utils/labels';
import { t, msg } from '../../i18n';

/** PRD MED-4: a skipped dose must say why. */
const SKIP_REASONS = [msg('Forgot'), msg('Side effects'), msg('Ran out of medicine'), msg('Felt unwell / could not take it'), msg('Doctor advised to stop')];

/** A dose from either response shape: the flat `doses` list, or the older morning/noon/night schedule. */
type DoseRow = Partial<TodayDose & MedicationReminder>;

interface MedicationTodayCardProps {
  scheduleData: TodayMedicationsResponse | null;
  onRefresh: () => void;
}

export const MedicationTodayCard: React.FC<MedicationTodayCardProps> = ({ scheduleData, onRefresh }) => {
  const [skippingId, setSkippingId] = useState<string | null>(null);
  const [skipReason, setSkipReason] = useState('');
  const [otherReason, setOtherReason] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<{ id: string; message: string } | null>(null);

  const handleAction = async (reminderId: string, action: 'TAKEN' | 'SKIPPED', reason?: string) => {
    setBusyId(reminderId);
    setError(null);
    try {
      await medicationsApi.logDoseStatus(reminderId, action, reason);
      setSkippingId(null);
      setSkipReason('');
      setOtherReason('');
      onRefresh();
    } catch (err) {
      setError({ id: reminderId, message: getApiErrorMessage(err, t('Could not save this dose. Please try again.')) });
    } finally {
      setBusyId(null);
    }
  };

  const finalReason = skipReason === 'Other' ? otherReason.trim() : skipReason;

  const allDoses: DoseRow[] = (scheduleData?.doses && scheduleData.doses.length > 0)
    ? scheduleData.doses
    : [
        ...(scheduleData?.schedule?.morning || []),
        ...(scheduleData?.schedule?.noon || []),
        ...(scheduleData?.schedule?.night || []),
      ];

  return (
    <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-6">
      <div className="flex items-center justify-between mb-4">
        <div>
          <h2 className="text-lg font-bold text-medivault-navy flex items-center space-x-2">
            <Pill className="w-5 h-5 text-medivault-primary" />
            <span>{t('Today\'s Medication Doses')}</span>
          </h2>
          <p className="text-xs text-slate-500">{t('Scheduled times and daily adherence tracking')}</p>
        </div>
        <div className="flex items-center space-x-2 bg-teal-50 px-3 py-1.5 rounded-xl border border-teal-100">
          <ShieldCheck className="w-4 h-4 text-medivault-primary" />
          <span className="text-xs font-bold text-medivault-primary">
            {(() => {
              // Explicit denominator (design: "x of y"), never a bare percentage.
              const total = scheduleData?.total_doses ?? scheduleData?.total_scheduled;
              const taken = scheduleData?.doses_taken;
              if (total == null || total === 0) return t('No doses scheduled today');
              return t('{0} of {1} doses taken today', taken ?? 0, total);
            })()}
          </span>
        </div>
      </div>

      {/* Safety Notice */}
      <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 mb-4 flex items-start space-x-2.5 text-xs text-amber-800">
        <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
        <p>
          <strong>{t('Missed a dose?')}</strong> {t('Do not take extra to make up for it. Ask your doctor or pharmacist what to do for this medicine.')}
        </p>
      </div>

      {/* Doses List */}
      <div className="space-y-3">
        {allDoses.length === 0 ? (
          <p className="text-sm text-slate-400 py-6 text-center">{t('No medications scheduled for today')}</p>
        ) : (
          allDoses.map((dose, idx) => {
            const doseId = dose.id || dose.reminder_id || `dose-${idx}`;
            const timeDisplay = dose.dose_time ? dose.dose_time.slice(0, 5) : dose.reminder_time || '';
            const brand = dose.brand_name || dose.medication_name || 'Medication';
            const generic = dose.generic_name || dose.medication_name || '';
            const slot = doseSlotLabel(dose.time_slot || dose.label);

            return (
              <div
                key={doseId}
                className={`p-3.5 rounded-xl border transition ${
                  dose.status === 'TAKEN'
                    ? 'bg-emerald-50/50 border-emerald-200'
                    : dose.status === 'SKIPPED'
                    ? 'bg-rose-50/40 border-rose-200 opacity-60'
                    : 'bg-white border-slate-200 hover:border-slate-300'
                }`}
              >
                <div className="flex items-center justify-between gap-3">
                <div className="flex items-center space-x-3">
                  <div
                    className={`w-10 h-10 rounded-lg flex items-center justify-center font-bold text-xs ${
                      dose.status === 'TAKEN'
                        ? 'bg-emerald-100 text-emerald-700'
                        : 'bg-slate-100 text-slate-700'
                    }`}
                  >
                    <Clock className="w-4 h-4" />
                  </div>
                  <div>
                    <h4 className="text-sm font-semibold text-slate-900">
                      {brand} {dose.strength && <span className="text-xs font-normal text-slate-500">({dose.strength})</span>}
                    </h4>
                    <p className="text-xs text-slate-400">
                      {t('{0}Slot:', generic && t('Generic: {0} • ', generic))} <strong>{slot}</strong> {timeDisplay && `(${timeDisplay})`}
                    </p>
                    {dose.instructions && (
                      <p className="text-[11px] text-teal-700 font-medium mt-0.5">{dose.instructions}</p>
                    )}
                  </div>
                </div>

                {/* Actions */}
                <div className="flex items-center space-x-2">
                  {dose.status === 'PENDING' ? (
                    <>
                      <button
                        onClick={() => {
                          setSkippingId(skippingId === doseId ? null : doseId);
                          setSkipReason('');
                          setOtherReason('');
                        }}
                        disabled={busyId === doseId}
                        className="px-2.5 py-1.5 text-xs text-slate-600 hover:text-rose-600 rounded-lg hover:bg-rose-50 border border-slate-200 disabled:opacity-50"
                      >
                        {t('Skip')}
                      </button>
                      <button
                        onClick={() => handleAction(doseId, 'TAKEN')}
                        disabled={busyId === doseId}
                        className="flex items-center space-x-1 px-3 py-1.5 bg-emerald-600 text-white rounded-lg text-xs font-semibold hover:bg-emerald-700 shadow-sm disabled:opacity-50"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>{t('Taken')}</span>
                      </button>
                    </>
                  ) : (
                    <span
                      className={`text-xs font-bold px-2.5 py-1 rounded-md ${
                        dose.status === 'TAKEN' ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                      }`}
                    >
                      {dose.status === 'TAKEN' ? t('Taken') : dose.status === 'SKIPPED' ? t('Skipped') : dose.status}
                    </span>
                  )}
                </div>
                </div>

                {skippingId === doseId && (
                  <div className="mt-3 pt-3 border-t border-slate-200 space-y-2">
                    <p className="text-xs font-semibold text-slate-700">{t('Why are you skipping this dose?')}</p>
                    <div className="flex flex-wrap gap-1.5">
                      {[...SKIP_REASONS, msg('Other')].map((r) => (
                        <button
                          key={r}
                          type="button"
                          onClick={() => setSkipReason(r)}
                          className={`px-2.5 py-1 rounded-full border text-xs ${
                            skipReason === r
                              ? 'bg-medivault-primary text-white border-medivault-primary'
                              : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                          }`}
                        >
                          {t(r)}
                        </button>
                      ))}
                    </div>
                    {skipReason === 'Other' && (
                      <input
                        type="text"
                        maxLength={255}
                        value={otherReason}
                        onChange={(e) => setOtherReason(e.target.value)}
                        placeholder={t('Tell us why')}
                        className="w-full p-2 text-xs border border-slate-300 rounded-lg"
                      />
                    )}
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={!finalReason || busyId === doseId}
                        onClick={() => handleAction(doseId, 'SKIPPED', finalReason)}
                        className="px-3 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-bold hover:bg-rose-700 disabled:opacity-50"
                      >
                        {busyId === doseId ? t('Saving…') : t('Skip this dose')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setSkippingId(null)}
                        className="px-3 py-1.5 rounded-lg border border-slate-300 text-slate-700 text-xs font-semibold hover:bg-slate-50"
                      >
                        {t('Cancel')}
                      </button>
                    </div>
                  </div>
                )}

                {error?.id === doseId && (
                  <p className="mt-2 text-xs text-rose-700 flex items-center gap-1">
                    <AlertCircle className="w-3.5 h-3.5" /> {error?.message}
                  </p>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};

