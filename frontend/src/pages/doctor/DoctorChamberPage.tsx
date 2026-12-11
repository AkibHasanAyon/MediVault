import React, { useState, useEffect, useCallback } from 'react';
import { DoctorQueueSidebar } from '../../components/doctor/DoctorQueueSidebar';
import { PatientBriefCard } from '../../components/doctor/PatientBriefCard';
import { PrescriptionCanvas } from '../../components/doctor/PrescriptionCanvas';
import { QrScannerModal } from '../../components/doctor/QrScannerModal';
import { TodayAppointmentsPanel } from '../../components/doctor/TodayAppointmentsPanel';
import { ConsultationWorkspace } from '../../components/doctor/ConsultationWorkspace';
import { queueApi, DoctorLiveQueue, QueueEntry } from '../../api/queue';
import { DoctorScanResult } from '../../api/sharing';
import { useQueueWebSocket } from '../../hooks/useQueueWebSocket';
import { Scan, Stethoscope, Wifi, WifiOff, AlertTriangle } from 'lucide-react';
import { PendingApprovalCard } from '../../components/common/PendingApprovalCard';
import { useAuth } from '../../context/AuthContext';
import { getApiErrorMessage } from '../../utils/apiError';
import { t } from '../../i18n';

export const DoctorChamberPage: React.FC = () => {
  const { user } = useAuth();
  const [queueData, setQueueData] = useState<DoctorLiveQueue | null>(null);
  const [queueError, setQueueError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [selectedEntry, setSelectedEntry] = useState<QueueEntry | null>(null);
  const [scan, setScan] = useState<DoctorScanResult | null>(null);
  const [mismatchConfirmedFor, setMismatchConfirmedFor] = useState<string | null>(null);
  const [shareExpired, setShareExpired] = useState(false);
  const [isScannerOpen, setIsScannerOpen] = useState(false);

  // Clinic and doctor come from the signed-in profile; never from hard-coded ids.
  const clinic = user?.clinics?.[0];
  const clinicId = user?.clinic_id;
  const doctorId = user?.doctor_profile_id;
  const isUnverified = user?.is_verified_practitioner === false;

  const loadQueue = useCallback(async () => {
    try {
      const data = await queueApi.getDoctorLiveQueue();
      setQueueData(data);
      setQueueError(null);
      if (data.current_patient) {
        setSelectedEntry(data.current_patient);
      }
    } catch (err) {
      setQueueData(null);
      setQueueError(getApiErrorMessage(err, t('Could not load your queue.')));
    }
  }, []);

  useEffect(() => {
    loadQueue();
  }, [loadQueue]);

  // Real-time WebSocket hook for chamber queue updates
  const { isConnected } = useQueueWebSocket(clinicId, doctorId, () => {
    loadQueue();
  });

  // Queue actions the server refuses (illegal transition, another patient already called in,
  // nobody waiting) come back with a reason; show it instead of failing silently.
  const runQueueAction = async (action: () => Promise<unknown>) => {
    setActionError(null);
    try {
      await action();
    } catch (err) {
      setActionError(getApiErrorMessage(err, t('Queue action failed. Please try again.')));
    }
    loadQueue();
  };

  const handleCallNext = () => runQueueAction(() => queueApi.doctorCallNext());

  const handleStartConsultation = (entryId: string) =>
    runQueueAction(() => queueApi.doctorStartConsultation(entryId));

  const handleFinishConsultation = (entryId: string) =>
    runQueueAction(() => queueApi.doctorFinishConsultation(entryId));

  const handleSkipPatient = (entryId: string) => runQueueAction(() => queueApi.doctorSkipPatient(entryId));

  const handleNoShow = (entryId: string) => runQueueAction(() => queueApi.doctorNoShow(entryId));

  const handleUndoCall = (entryId: string) => runQueueAction(() => queueApi.doctorUndoCall(entryId));

  const handleShareExpired = useCallback(() => {
    // Keep the "expired" notice in the brief card, but stop prescribing against a dead share.
    setShareExpired(true);
    setMismatchConfirmedFor(null);
  }, []);

  const shareActive = !!scan && !shareExpired && new Date(scan.expires_at).getTime() > Date.now();

  // Wrong-patient guard: the prescription always goes to the patient who shared their records.
  // If the doctor has a different queue patient selected, they must confirm before writing.
  const mismatch = !!(scan && selectedEntry && selectedEntry.patient !== scan.patient.id);
  const mismatchKey = scan && selectedEntry ? `${scan.share_id}:${selectedEntry.id}` : null;
  const mismatchConfirmed = mismatch && mismatchKey === mismatchConfirmedFor;
  const prescriptionClinicId =
    selectedEntry && scan && selectedEntry.patient === scan.patient.id ? selectedEntry.clinic : clinicId;

  return (
    <main className="flex-1 flex flex-col">

      {/* Doctor Action Bar */}
      <div className="bg-white border-b border-slate-200 px-4 sm:px-6 py-3 flex flex-wrap gap-3 items-center justify-between">
        <div className="flex items-center space-x-3">
          <Stethoscope className="w-5 h-5 text-medivault-primary" />
          <div>
            <h2 className="text-sm font-bold text-medivault-navy">
              {t('Chamber Consultation Desk • {0}', user?.full_name)}
            </h2>
            <p className="text-[11px] text-slate-500">
              {user?.bmdc_number ? t('BM&DC Reg: {0}', user.bmdc_number) : t('BM&DC number not on file')}
              {clinic
                ? ` • ${clinic.name}${clinic.branch ? `, ${clinic.branch}` : ''}${
                    clinic.chamber_number ? t(' • Chamber {0}', clinic.chamber_number) : ''
                  }`
                : t(' • No clinic chamber assigned')}
            </p>
          </div>
        </div>

        <div className="flex items-center space-x-3">
          {/* WebSocket Status */}
          {clinicId && (
            <div className="flex items-center space-x-1.5 text-xs px-2.5 py-1 rounded-full bg-slate-100 font-medium">
              {isConnected ? (
                <>
                  <Wifi className="w-3.5 h-3.5 text-emerald-500" />
                  <span className="text-emerald-700">{t('Live Queue Synced')}</span>
                </>
              ) : (
                <>
                  <WifiOff className="w-3.5 h-3.5 text-slate-400" />
                  <span className="text-slate-500">{t('Connecting...')}</span>
                </>
              )}
            </div>
          )}

          <button
            onClick={() => setIsScannerOpen(true)}
            disabled={isUnverified}
            className="flex items-center space-x-1.5 px-4 py-2 bg-medivault-navy text-white rounded-xl text-xs font-bold hover:bg-slate-800 transition shadow-sm disabled:opacity-50"
          >
            <Scan className="w-4 h-4 text-teal-400" />
            <span>{t('Scan Patient QR Pass')}</span>
          </button>
        </div>
      </div>

      {isUnverified ? (
        <div className="max-w-xl w-full mx-auto mt-10 px-4">
          <PendingApprovalCard title={t('BM&DC verification pending')}>
            <p>
              {t('Your registration {0}is being checked by a MediVault administrator. Patient records, the chamber queue and prescribing unlock once your account is approved.', user?.bmdc_number ? `(${user.bmdc_number}) ` : '')}
            </p>
          </PendingApprovalCard>
        </div>
      ) : (
        /* Main Chamber Layout: Sidebar + Canvas */
        <div className="flex-1 flex flex-col lg:flex-row lg:items-start">
          {/* Left: Queue Sidebar */}
          <DoctorQueueSidebar
            queueData={queueData}
            onCallNext={handleCallNext}
            onStartConsultation={handleStartConsultation}
            onFinishConsultation={handleFinishConsultation}
            onSkipPatient={handleSkipPatient}
            onNoShow={handleNoShow}
            onUndoCall={handleUndoCall}
            onSelectPatient={(entry) => setSelectedEntry(entry)}
            selectedEntryId={selectedEntry?.id}
          />

          {/* Right: Brief + Prescription Canvas */}
          <div className="flex-1 min-w-0 p-4 sm:p-6 space-y-6">
            {queueError && (
              <div className="p-3 rounded-xl border border-rose-200 bg-rose-50 text-xs text-rose-800">{queueError}</div>
            )}
            {actionError && (
              <div className="p-3 rounded-xl border border-rose-200 bg-rose-50 text-xs text-rose-800 flex items-start justify-between gap-2">
                <span>{actionError}</span>
                <button onClick={() => setActionError(null)} className="font-bold" aria-label={t('Dismiss')}>
                  ×
                </button>
              </div>
            )}

            <TodayAppointmentsPanel />

            <PatientBriefCard scan={scan} onExpired={handleShareExpired} />

            {shareActive && scan && <ConsultationWorkspace scan={scan} />}

            {shareActive && mismatch && !mismatchConfirmed && (
              <div className="p-4 rounded-2xl border border-amber-300 bg-amber-50 text-amber-900 text-sm">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-bold">{t('Patient mismatch')}</p>
                    <p className="text-xs mt-1">
                      {t('The selected queue token is')} <strong>{selectedEntry?.token_display} · {selectedEntry?.patient_name}</strong>{t(', but the records you unlocked belong to')} <strong>{scan?.patient.name}</strong>{t('. A prescription can only be written for the patient who shared their records.')}
                    </p>
                    <div className="flex flex-wrap gap-2 mt-3">
                      <button
                        onClick={() => setMismatchConfirmedFor(mismatchKey)}
                        className="px-3 py-1.5 rounded-lg bg-amber-600 text-white text-xs font-bold hover:bg-amber-700"
                      >
                        {t('Continue with {0}', scan?.patient.name)}
                      </button>
                      <button
                        onClick={() => setIsScannerOpen(true)}
                        className="px-3 py-1.5 rounded-lg border border-amber-400 text-amber-900 text-xs font-bold hover:bg-amber-100"
                      >
                        {t('Scan {0}\'s pass instead', selectedEntry?.patient_name)}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {shareActive && scan && (!mismatch || mismatchConfirmed) ? (
              <PrescriptionCanvas
                key={scan.share_id}
                patientId={scan.patient.id}
                patientName={scan.patient.name}
                familyMemberId={scan.permitted_scope?.family_member_id ?? null}
                clinicId={prescriptionClinicId}
                onSuccess={() => loadQueue()}
              />
            ) : !shareActive ? (
              <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-slate-400">
                <p className="text-sm font-semibold text-slate-600">{t('Prescription writer locked')}</p>
                <p className="text-xs text-slate-500 mt-1">
                  {t('Scan the patient\'s consultation QR pass first. Prescriptions can only be written while the patient\'s share is active.')}
                </p>
              </div>
            ) : null}
          </div>
        </div>
      )}

      <QrScannerModal
        isOpen={isScannerOpen}
        onClose={() => setIsScannerOpen(false)}
        onScanSuccess={(result) => {
          setScan(result);
          setShareExpired(false);
          setMismatchConfirmedFor(null);
        }}
      />
    </main>
  );
};
