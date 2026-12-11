import React, { useState, useEffect } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { ShieldAlert, Clock, RefreshCw, XCircle, AlertCircle, TimerOff, QrCode } from 'lucide-react';
import { Modal } from '../common/Modal';
import { EphemeralQRData, ShareScope, sharingApi } from '../../api/sharing';
import { documentsApi, MedicalDocument } from '../../api/documents';
import { getApiErrorMessage } from '../../utils/apiError';
import { t } from '../../i18n';

interface EphemeralQrModalProps {
  isOpen: boolean;
  onClose: () => void;
}

type Phase = 'choose' | 'generating' | 'active' | 'expired' | 'revoked';

const secondsUntil = (iso: string) => Math.max(0, Math.floor((new Date(iso).getTime() - Date.now()) / 1000));
const formatTime = (secs: number) =>
  `${Math.floor(secs / 60).toString().padStart(2, '0')}:${(secs % 60).toString().padStart(2, '0')}`;

/** Human-readable list of what a share actually releases (from the server's permitted_scope). */
const describeScope = (scope: ShareScope | undefined): { shared: string[]; notShared: string[] } => {
  const shared: string[] = [];
  const notShared: string[] = [];
  if (!scope) return { shared, notShared };
  (scope.vitals_90d ? shared : notShared).push(t('90-day vitals (glucose, blood pressure) and danger alerts'));
  (scope.active_medications ? shared : notShared).push(t('Active medication list'));
  if (scope.all_documents) shared.push(t('All your medical records'));
  else if (scope.specific_document_ids?.length) shared.push(t('{0} selected record(s)', scope.specific_document_ids.length));
  else notShared.push(t('Medical records'));
  return { shared, notShared };
};

export const EphemeralQrModal: React.FC<EphemeralQrModalProps> = ({ isOpen, onClose }) => {
  const [phase, setPhase] = useState<Phase>('choose');
  const [qrData, setQrData] = useState<EphemeralQRData | null>(null);
  const [remainingSeconds, setRemainingSeconds] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [isRevoking, setIsRevoking] = useState(false);
  const [confirmRevoke, setConfirmRevoke] = useState(false);
  const [choice, setChoice] = useState({ vitals_90d: true, active_medications: true });
  // Records: all, a chosen few (P33 per-record picker), or none.
  const [docsMode, setDocsMode] = useState<'ALL' | 'SOME' | 'NONE'>('ALL');
  const [records, setRecords] = useState<MedicalDocument[] | null>(null);
  const [picked, setPicked] = useState<string[]>([]);

  useEffect(() => {
    if (!isOpen || docsMode !== 'SOME' || records !== null) return;
    documentsApi
      .getTimeline()
      .then((docs) => setRecords(docs.filter((d) => d.processing_status !== 'FAILED')))
      .catch(() => setRecords([]));
  }, [isOpen, docsMode, records]);

  // Reset to the scope chooser each time the modal opens.
  useEffect(() => {
    if (isOpen) {
      setPhase('choose');
      setQrData(null);
      setError(null);
      setConfirmRevoke(false);
      setRecords(null);
      setPicked([]);
    }
  }, [isOpen]);

  // Countdown from the server's expires_at, not a client-side guess.
  useEffect(() => {
    if (phase !== 'active' || !qrData) return;
    const tick = () => {
      const left = secondsUntil(qrData.expires_at);
      setRemainingSeconds(left);
      if (left <= 0) setPhase('expired');
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [phase, qrData]);

  const generate = async () => {
    setError(null);
    setPhase('generating');
    try {
      const data = await sharingApi.generateQR({
        ...choice,
        all_documents: docsMode === 'ALL',
        specific_document_ids: docsMode === 'SOME' ? picked : [],
      });
      setQrData(data);
      setPhase('active');
    } catch (err) {
      setError(getApiErrorMessage(err, t('Could not create a consultation pass.')));
      setPhase('choose');
    }
  };

  const handleRevoke = async () => {
    if (!qrData?.share_id) return;
    setIsRevoking(true);
    setError(null);
    try {
      await sharingApi.revokeQR(qrData.share_id);
      setPhase('revoked');
    } catch (err) {
      setError(getApiErrorMessage(err, t('Revoking failed. Your doctor may still have access — please try again.')));
    } finally {
      setIsRevoking(false);
      setConfirmRevoke(false);
    }
  };

  const recordsChosen = docsMode === 'ALL' || (docsMode === 'SOME' && picked.length > 0);
  const nothingChosen = !choice.vitals_90d && !choice.active_medications && !recordsChosen;
  const someWithoutPick = docsMode === 'SOME' && picked.length === 0;
  const { shared, notShared } = describeScope(qrData?.permitted_scope);

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={t('Consultation QR Pass')}>
      <div className="flex flex-col items-center text-center space-y-4">
        {error && (
          <div className="w-full p-3 rounded-xl border border-rose-200 bg-rose-50 text-rose-800 text-xs flex items-start gap-2 text-left">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {(phase === 'choose' || phase === 'generating') && (
          <div className="w-full text-left space-y-3">
            <p className="text-xs text-slate-600">
              {t('Choose what your doctor can see. The pass works for 30 minutes, is read-only, and you can revoke it at any time.')}
            </p>
            {[
              { key: 'vitals_90d', label: t('90-day vitals and danger alerts'), hint: t('Glucose, blood pressure, weight') },
              { key: 'active_medications', label: t('Active medications'), hint: t('Your current medicine list') },
            ].map((opt) => (
              <label
                key={opt.key}
                className="flex items-start gap-3 p-3 rounded-xl border border-slate-200 hover:bg-slate-50 cursor-pointer"
              >
                <input
                  type="checkbox"
                  className="mt-0.5 accent-teal-700"
                  checked={choice[opt.key as keyof typeof choice]}
                  onChange={(e) => setChoice((c) => ({ ...c, [opt.key]: e.target.checked }))}
                />
                <span>
                  <span className="block text-sm font-semibold text-slate-800">{opt.label}</span>
                  <span className="block text-xs text-slate-500">{opt.hint}</span>
                </span>
              </label>
            ))}
            <fieldset className="p-3 rounded-xl border border-slate-200 space-y-2">
              <legend className="px-1 text-sm font-semibold text-slate-800">{t('Medical records')}</legend>
              {(
                [
                  ['ALL', t('All records'), t('Prescriptions, lab reports and other documents')],
                  ['SOME', t('Choose records'), t('Only the ones you tick')],
                  ['NONE', t('No records'), ''],
                ] as const
              ).map(([key, label, hint]) => (
                <label key={key} className="flex items-start gap-3 cursor-pointer">
                  <input
                    type="radio"
                    name="docs-mode"
                    className="mt-1 accent-teal-700"
                    checked={docsMode === key}
                    onChange={() => setDocsMode(key)}
                  />
                  <span>
                    <span className="block text-sm text-slate-800">{label}</span>
                    {hint && <span className="block text-xs text-slate-500">{hint}</span>}
                  </span>
                </label>
              ))}
              {docsMode === 'SOME' && (
                <div className="mt-1 max-h-48 overflow-y-auto rounded-lg border border-slate-200 divide-y divide-slate-100">
                  {records === null ? (
                    <p className="p-2 text-xs text-slate-500">{t('Loading records…')}</p>
                  ) : records.length === 0 ? (
                    <p className="p-2 text-xs text-slate-500">{t('No records to choose from.')}</p>
                  ) : (
                    records.map((r) => (
                      <label key={r.id} className="flex items-start gap-2 p-2 cursor-pointer hover:bg-slate-50">
                        <input
                          type="checkbox"
                          className="mt-0.5 accent-teal-700"
                          checked={picked.includes(r.id)}
                          onChange={(e) => setPicked((prev) => (e.target.checked ? [...prev, r.id] : prev.filter((x) => x !== r.id)))}
                          aria-label={t('Share {0}', r.title || 'record')}
                        />
                        <span className="text-xs">
                          <span className="block font-semibold text-slate-800">{r.title || t('Untitled record')}</span>
                          <span className="block text-slate-500">{r.document_date}</span>
                        </span>
                      </label>
                    ))
                  )}
                </div>
              )}
            </fieldset>
            <button
              onClick={generate}
              disabled={nothingChosen || someWithoutPick || phase === 'generating'}
              className="w-full py-2.5 rounded-xl bg-medivault-primary text-white text-sm font-bold hover:bg-teal-700 disabled:opacity-50 flex items-center justify-center gap-2"
            >
              {phase === 'generating' ? <RefreshCw className="w-4 h-4 animate-spin" /> : <QrCode className="w-4 h-4" />}
              <span>{phase === 'generating' ? t('Creating pass…') : t('Create 30-minute pass')}</span>
            </button>
            {(nothingChosen || someWithoutPick) && (
              <p className="text-xs text-slate-500">{someWithoutPick ? t('Tick at least one record, or choose another option.') : t('Select at least one item to share.')}</p>
            )}
          </div>
        )}

        {phase === 'active' && qrData && (
          <>
            <p className="text-xs text-slate-500 max-w-sm">{t('Show this code to your doctor at the chamber.')}</p>
            <div className="p-4 bg-white rounded-2xl border-2 border-dashed border-teal-300 shadow-inner">
              <QRCodeSVG value={qrData.qr_payload} size={200} level="M" includeMargin={true} />
            </div>
            <div className="flex items-center space-x-2 text-xs font-bold text-medivault-navy bg-slate-100 px-3 py-1.5 rounded-full">
              <Clock className="w-3.5 h-3.5 text-medivault-primary" />
              <span>{t('Expires in {0}', formatTime(remainingSeconds))}</span>
            </div>
          </>
        )}

        {phase === 'expired' && (
          <div className="w-full p-6 rounded-2xl bg-slate-50 border border-slate-200 flex flex-col items-center">
            <TimerOff className="w-10 h-10 text-slate-400 mb-2" />
            <span className="text-sm font-bold text-slate-700">{t('Pass expired')}</span>
            <span className="text-xs text-slate-500 mt-1">{t('Your doctor can no longer open your records with this code.')}</span>
            <button
              onClick={() => setPhase('choose')}
              className="mt-3 px-3 py-1.5 bg-medivault-primary text-white text-xs font-semibold rounded-lg hover:bg-teal-700"
            >
              {t('Create a new pass')}
            </button>
          </div>
        )}

        {phase === 'revoked' && (
          <div className="w-full p-6 rounded-2xl bg-rose-50 border border-rose-200 flex flex-col items-center">
            <XCircle className="w-10 h-10 text-rose-500 mb-2" />
            <span className="text-sm font-bold text-rose-800">{t('Access revoked')}</span>
            <span className="text-xs text-rose-700 mt-1">{t('The doctor can no longer open your records with this pass.')}</span>
            <button
              onClick={() => setPhase('choose')}
              className="mt-3 px-3 py-1.5 bg-rose-600 text-white text-xs font-semibold rounded-lg hover:bg-rose-700"
            >
              {t('Create a new pass')}
            </button>
          </div>
        )}

        {/* What this pass releases — taken from the server's response */}
        {(phase === 'active' || phase === 'expired') && qrData && (
          <div className="w-full bg-slate-50 p-3 rounded-xl border border-slate-100 text-left text-xs text-slate-600">
            <p className="font-semibold text-slate-700 mb-1">{t('This pass shares:')}</p>
            <ul className="list-disc list-inside space-y-0.5 text-[11px]">
              {shared.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ul>
            {notShared.length > 0 && (
              <p className="text-[11px] text-slate-500 mt-2">{t('Not shared: {0}.', notShared.join(', '))}</p>
            )}
          </div>
        )}

        {phase === 'active' &&
          (confirmRevoke ? (
            <div className="w-full p-3 rounded-xl border border-rose-200 bg-rose-50 text-left">
              <p className="text-xs text-rose-800 font-semibold">{t('Revoke this pass now? Your doctor loses access immediately.')}</p>
              <div className="flex gap-2 mt-2">
                <button
                  onClick={handleRevoke}
                  disabled={isRevoking}
                  className="px-3 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-bold hover:bg-rose-700 disabled:opacity-50"
                >
                  {isRevoking ? t('Revoking…') : t('Yes, revoke')}
                </button>
                <button
                  onClick={() => setConfirmRevoke(false)}
                  className="px-3 py-1.5 rounded-lg border border-slate-300 text-slate-700 text-xs font-semibold hover:bg-white"
                >
                  {t('Keep sharing')}
                </button>
              </div>
            </div>
          ) : (
            <button
              onClick={() => setConfirmRevoke(true)}
              className="w-full py-2.5 rounded-xl border border-rose-200 text-rose-600 hover:bg-rose-50 text-xs font-bold transition flex items-center justify-center space-x-1.5"
            >
              <ShieldAlert className="w-4 h-4 text-rose-500" />
              <span>{t('Revoke Doctor Access Now')}</span>
            </button>
          ))}
      </div>
    </Modal>
  );
};
